import { Body, Controller, DefaultValuePipe, Get, NotFoundException, ParseIntPipe, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DeliveriesService } from './deliveries.service';
import { DeliveryJwtAuthGuard } from './guards/delivery-jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UpdateDeliveryAreasDto } from './dto/update-delivery-zones.dto';
import { UpdatePayoutInfoDto } from './dto/update-payout-info.dto';
import { DeliveryEarningsService } from './delivery-earnings.service';

// Perfil del delivery independiente (ver ADR-026/ADR-028).
@ApiTags('delivery-profile')
@ApiBearerAuth()
@UseGuards(DeliveryJwtAuthGuard)
@Controller('delivery-profile')
export class DeliveryProfileController {
  constructor(
    private readonly deliveriesService: DeliveriesService,
    private readonly earnings: DeliveryEarningsService,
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
}
