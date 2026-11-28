import { Body, Controller, Get, NotFoundException, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DeliveriesService } from './deliveries.service';
import { DeliveryJwtAuthGuard } from './guards/delivery-jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UpdateDeliveryAreasDto } from './dto/update-delivery-zones.dto';

// Perfil del delivery independiente (ver ADR-026/ADR-028).
@ApiTags('delivery-profile')
@ApiBearerAuth()
@UseGuards(DeliveryJwtAuthGuard)
@Controller('delivery-profile')
export class DeliveryProfileController {
  constructor(private readonly deliveriesService: DeliveriesService) {}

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
    };
  }

  @Put('zones')
  @ApiOperation({ summary: 'Elegir los barrios donde trabaja (Google, ver ADR-028)' })
  async updateZones(@CurrentUser() user: any, @Body() dto: UpdateDeliveryAreasDto) {
    return { areas: await this.deliveriesService.updateAreas(user.id, dto.areaPlaceIds) };
  }
}
