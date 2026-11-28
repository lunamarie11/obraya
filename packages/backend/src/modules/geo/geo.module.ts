import { Module } from '@nestjs/common';
import { GooglePlacesService } from './google-places.service';
import { GeoController } from './geo.controller';

// Ver ADR-028 (rev. 19/11).
@Module({
  controllers: [GeoController],
  providers: [GooglePlacesService],
  exports: [GooglePlacesService],
})
export class GeoModule {}
