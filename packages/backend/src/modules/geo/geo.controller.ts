import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { GooglePlacesService } from './google-places.service';

// Ver ADR-028 (rev. 19/11): proxy del buscador de Google Places. Público
// (el checkout y el registro de repartidores lo usan) y con límite propio
// por IP para que nadie lo use para gastar la cuenta de Google.
@ApiTags('geo')
@Controller('public/places')
@Throttle({ api: { limit: 60, ttl: 60000 } })
export class GeoController {
  constructor(private readonly places: GooglePlacesService) {}

  @Get('status')
  @ApiOperation({ summary: '¿Está disponible el buscador de Google?' })
  status() {
    return { enabled: this.places.isEnabled() };
  }

  @Get('autocomplete')
  @ApiOperation({ summary: 'Sugerencias de direcciones (kind=address) o barrios/localidades (kind=area)' })
  async autocomplete(
    @Query('input') input = '',
    @Query('kind') kind = 'address',
    @Query('session') session?: string,
  ) {
    if (input.length > 200) throw new BadRequestException('Búsqueda demasiado larga');
    return this.places.autocomplete(input, kind === 'area' ? 'area' : 'address', session?.slice(0, 100));
  }

  @Get(':placeId')
  @ApiOperation({ summary: 'Dirección completa de un lugar elegido en el buscador' })
  async place(@Param('placeId') placeId: string, @Query('session') session?: string) {
    if (!/^[A-Za-z0-9_-]{10,300}$/.test(placeId)) throw new BadRequestException('Lugar inválido');
    return this.places.getPlace(placeId, session?.slice(0, 100));
  }
}
