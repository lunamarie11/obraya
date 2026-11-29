import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  Headers,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DeliveriesService } from './deliveries.service';
import { DeliveryJwtAuthGuard } from './guards/delivery-jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UpdateDeliveryAreasDto } from './dto/update-delivery-zones.dto';
import { UpdatePayoutInfoDto } from './dto/update-payout-info.dto';
import { DeliveryEarningsService } from './delivery-earnings.service';
import { DeliveryVerificationService } from './delivery-verification.service';
import { DeliveryAlertsService } from './delivery-alerts.service';
import { NativePushTokenDto, PushSubscriptionDto, RemovePushSubscriptionDto, UpdateAvailabilityDto } from './dto/push.dto';
import { UpdateVerificationDetailsDto } from './dto/verification.dto';
import { DeliveryDocumentType, MAX_DOCUMENT_BYTES } from './verification-rules';

// Perfil del delivery independiente (ver ADR-026/ADR-028).
@ApiTags('delivery-profile')
@ApiBearerAuth()
@UseGuards(DeliveryJwtAuthGuard)
@Controller('delivery-profile')
export class DeliveryProfileController {
  constructor(
    private readonly deliveriesService: DeliveriesService,
    private readonly earnings: DeliveryEarningsService,
    private readonly verification: DeliveryVerificationService,
    private readonly alerts: DeliveryAlertsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Perfil del delivery logueado (vehículo y zonas)' })
  async me(@CurrentUser() user: any) {
    const d = await this.deliveriesService.findById(user.id);
    if (!d) throw new NotFoundException('Delivery no encontrado');
    return {
      id: d.id,
      firstName: d.firstName,
      lastName: d.lastName,
      vehicleType: d.vehicleType,
      isAvailable: d.isAvailable,
      verificationStatus: d.verificationStatus,
      // ADR-030: por qué no ve pedidos (sin verificar, en revisión, licencia/seguro vencidos).
      orderBlockReason: await this.verification.orderBlockReason(d.id),
      zipCodes: d.zipCodes ?? [],
      areas: d.areas ?? [],
      payoutInfo: {
        cuil: d.cuil,
        holderName: d.payoutHolderName,
        cbu: d.payoutCbu,
        alias: d.payoutAlias,
      },
    };
  }

  @Put('zones')
  @ApiOperation({ summary: 'Elegir los barrios donde trabaja (Google, ver ADR-028)' })
  async updateZones(@CurrentUser() user: any, @Body() dto: UpdateDeliveryAreasDto) {
    return { areas: await this.deliveriesService.updateAreas(user.id, dto.areaPlaceIds) };
  }

  @Get('earnings')
  @ApiOperation({ summary: 'Mis ganancias: saldo, totales y movimientos (ver ADR-029)' })
  async earningsSummary(
    @CurrentUser() user: any,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(30), ParseIntPipe) limit: number,
  ) {
    return this.earnings.summary(user.id, page, limit);
  }

  @Put('payout-info')
  @ApiOperation({ summary: 'Datos para cobrar (CUIL, titular, CBU/CVU o alias)' })
  async updatePayoutInfo(@CurrentUser() user: any, @Body() dto: UpdatePayoutInfoDto) {
    return this.deliveriesService.updatePayoutInfo(user.id, dto);
  }

  // ── Verificación (ADR-030) ──────────────────────────────────────────────

  @Get('verification')
  @ApiOperation({ summary: 'Estado de la verificación y documentos cargados' })
  async verificationStatus(@CurrentUser() user: any) {
    return this.verification.getStatus(user.id);
  }

  @Put('verification/details')
  @ApiOperation({ summary: 'Fecha de nacimiento y CUIL' })
  async verificationDetails(@CurrentUser() user: any, @Body() dto: UpdateVerificationDetailsDto) {
    return this.verification.updateDetails(user.id, dto);
  }

  @Post('verification/documents/:type')
  @ApiOperation({ summary: 'Subir un documento (JPG, PNG, WEBP o PDF, hasta 8 MB)' })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  async uploadDocument(
    @CurrentUser() user: any,
    @Param('type') type: DeliveryDocumentType,
    @UploadedFile() file: Express.Multer.File,
    @Body('expiresAt') expiresAt?: string,
  ) {
    return this.verification.uploadDocument(user.id, type, file, expiresAt);
  }

  @Post('verification/submit')
  @ApiOperation({ summary: 'Mandar la documentación a revisión' })
  async submitVerification(@CurrentUser() user: any) {
    return this.verification.submit(user.id);
  }

  // ── Avisos de pedidos (ADR-031) ─────────────────────────────────────────

  @Put('availability')
  @ApiOperation({ summary: 'Conectado / desconectado (solo se avisa a los conectados)' })
  async availability(@CurrentUser() user: any, @Body() dto: UpdateAvailabilityDto) {
    return this.deliveriesService.setAvailability(user.id, dto.available);
  }

  @Get('push')
  @ApiOperation({ summary: 'Clave pública VAPID y si este repartidor tiene avisos activos' })
  async pushInfo(@CurrentUser() user: any) {
    return {
      publicKey: this.alerts.getPublicKey(),
      subscribed: await this.alerts.hasSubscription(user.id),
    };
  }

  @Post('push/subscriptions')
  @ApiOperation({ summary: 'Registrar este navegador para recibir avisos' })
  async subscribe(
    @CurrentUser() user: any,
    @Body() dto: PushSubscriptionDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    await this.alerts.subscribe(user.id, dto, userAgent);
    return { subscribed: true };
  }

  @Delete('push/subscriptions')
  @ApiOperation({ summary: 'Dejar de recibir avisos en este navegador' })
  async unsubscribe(@CurrentUser() user: any, @Body() dto: RemovePushSubscriptionDto) {
    await this.alerts.unsubscribe(user.id, dto.endpoint);
    return { subscribed: await this.alerts.hasSubscription(user.id) };
  }

  @Put('push/native')
  @ApiOperation({ summary: 'Token de push de la app nativa (Expo). null = dejar de recibir' })
  async nativePush(@CurrentUser() user: any, @Body() dto: NativePushTokenDto) {
    await this.alerts.setNativeToken(user.id, dto.token ?? null);
    return { ok: true };
  }
}
