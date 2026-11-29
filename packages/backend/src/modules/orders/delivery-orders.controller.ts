import { Body, Controller, Get, Post, Put, Param, UseGuards, ParseUUIDPipe, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { DeliverWithCodeDto } from './dto/delivery-trip.dto';
import { DeliveryFailureReason } from './entities/order.entity';
import { MAX_DOCUMENT_BYTES } from '../delivery/verification-rules';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { OrdersService } from './orders.service';
import { DeliveryJwtAuthGuard } from '../delivery/guards/delivery-jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

// Endpoints de pedidos del lado delivery independiente -- separados de
// OrdersController (backoffice del vendedor) y de la lógica de Driver interno
// (logistics/) para no tocar sus guards/rutas existentes. Ver ADR-026.
@ApiTags('delivery-orders')
@ApiBearerAuth()
@UseGuards(DeliveryJwtAuthGuard)
@Controller('delivery-orders')
export class DeliveryOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get('available')
  @ApiOperation({ summary: 'Listar pedidos disponibles para reclamar (sus zonas y su vehículo, ver ADR-028)' })
  async findAvailable(@CurrentUser() delivery: any) {
    return this.ordersService.findAvailableForDelivery(delivery.id);
  }

  @Get('mine')
  @ApiOperation({ summary: 'Listar los pedidos reclamados por el delivery logueado' })
  async findMine(@CurrentUser() delivery: any) {
    return this.ordersService.findAllForDelivery(delivery.id);
  }

  // ── ADR-033: ofertas (asignación automática) ────────────────────────────

  @Get('offers/active')
  @ApiOperation({ summary: 'Oferta vigente para este repartidor (o null)' })
  async activeOffer(@CurrentUser() delivery: any) {
    return (await this.ordersService.getActiveOffer(delivery.id)) ?? { offer: null };
  }

  @Post('offers/:offerId/accept')
  @ApiOperation({ summary: 'Aceptar la oferta: el pedido pasa a ser suyo' })
  async acceptOffer(@Param('offerId', ParseUUIDPipe) offerId: string, @CurrentUser() delivery: any) {
    return this.ordersService.acceptOffer(offerId, delivery.id);
  }

  @Post('offers/:offerId/reject')
  @ApiOperation({ summary: 'Rechazar la oferta: se le ofrece a otro repartidor' })
  async rejectOffer(@Param('offerId', ParseUUIDPipe) offerId: string, @CurrentUser() delivery: any) {
    return this.ordersService.rejectOffer(offerId, delivery.id);
  }

  @Post(':id/claim')
  @ApiOperation({ summary: 'Reclamar un pedido disponible' })
  async claim(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() delivery: any) {
    return this.ordersService.claimOrderForDelivery(id, delivery.id);
  }

  @Put(':id/unassign')
  @ApiOperation({ summary: 'Liberar un pedido reclamado' })
  async unassign(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() delivery: any) {
    return this.ordersService.unassignOrderForDelivery(id, delivery.id);
  }

  // ── ADR-032: etapas del viaje y prueba de entrega ───────────────────────

  @Put(':id/picked-up')
  @ApiOperation({ summary: 'Retiré el pedido del local (va en camino)' })
  async pickedUp(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() delivery: any) {
    return this.ordersService.markPickedUp(id, delivery.id, nameOf(delivery));
  }

  @Put(':id/arriving')
  @ApiOperation({ summary: 'Estoy llegando (avisa al comprador)' })
  async arriving(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() delivery: any) {
    return this.ordersService.markArriving(id, delivery.id, nameOf(delivery));
  }

  @Put(':id/delivered')
  @ApiOperation({ summary: 'Entregado, con el código de 4 dígitos que dicta el comprador' })
  async delivered(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DeliverWithCodeDto, @CurrentUser() delivery: any) {
    return this.ordersService.markDeliveredByDelivery(id, delivery.id, nameOf(delivery), dto);
  }

  @Post(':id/delivered-with-photo')
  @ApiOperation({ summary: 'Entregado sin código: foto + quién lo recibió' })
  @UseInterceptors(FileInterceptor('photo', { storage: memoryStorage(), limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  async deliveredWithPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() photo: Express.Multer.File,
    @Body('note') note: string,
    @Body('lat') lat: string,
    @Body('lng') lng: string,
    @CurrentUser() delivery: any,
  ) {
    return this.ordersService.markDeliveredWithPhoto(id, delivery.id, nameOf(delivery), photo, {
      note,
      lat: lat ? Number(lat) : undefined,
      lng: lng ? Number(lng) : undefined,
    });
  }

  @Post(':id/failed')
  @ApiOperation({ summary: 'No se pudo entregar (motivo, nota y foto opcional)' })
  @UseInterceptors(FileInterceptor('photo', { storage: memoryStorage(), limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  async failed(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() photo: Express.Multer.File | undefined,
    @Body('reason') reason: DeliveryFailureReason,
    @Body('note') note: string,
    @CurrentUser() delivery: any,
  ) {
    return this.ordersService.markDeliveryFailed(id, delivery.id, nameOf(delivery), { reason, note }, photo);
  }

  @Put(':id/returned')
  @ApiOperation({ summary: 'Devolví la mercadería al local' })
  async returned(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() delivery: any) {
    return this.ordersService.markReturnedByDelivery(id, delivery.id, nameOf(delivery));
  }
}

function nameOf(delivery: { firstName?: string; lastName?: string }): string {
  return `${delivery.firstName ?? ''} ${delivery.lastName ?? ''}`.trim() || 'Repartidor';
}
