import { ArrayMaxSize, IsArray, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

// Ver ADR-028 (rev. 19/11): barrios donde trabaja el delivery, elegidos en el
// buscador de Google (placeId).
export class UpdateDeliveryAreasDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(100)
  @Matches(/^[A-Za-z0-9_-]{10,300}$/, { each: true })
  areaPlaceIds: string[];
}
