import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FleetType } from '../entities/company.entity';

const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;

// Ver ADR-028 (rev. 19/11).
class RingOptionDto {
  @ApiProperty({ enum: [FleetType.PROPIA, FleetType.TERCERIZADA] })
  @IsIn([FleetType.PROPIA, FleetType.TERCERIZADA])
  type: FleetType;

  @ApiProperty({ description: 'Centavos de ARS' })
  @IsInt()
  @Min(0)
  shippingCost: number;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(720)
  promisedHours: number;
}

class DistanceRingDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  id: string;

  @ApiProperty({ description: 'Hasta cuántos km desde el local' })
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0.5)
  @Max(500)
  maxKm: number;

  @ApiProperty({ type: [RingOptionDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Cada distancia necesita al menos una opción de envío' })
  @ValidateNested({ each: true })
  @Type(() => RingOptionDto)
  options: RingOptionDto[];
}

class PickupConfigDto {
  @ApiProperty()
  @IsBoolean()
  enabled: boolean;

  @ApiProperty()
  @ValidateIf((o) => o.enabled)
  @IsString()
  @IsNotEmpty({ message: 'El retiro en el local necesita la dirección de retiro' })
  @MaxLength(300)
  address: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  hours?: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(720)
  promisedHours: number;

  @ApiProperty({ type: [String], description: 'Barrios (placeId de Google) donde se ofrece retiro. Vacío = todos' })
  @IsArray()
  @ArrayMaxSize(200)
  @Matches(PLACE_ID, { each: true })
  areaPlaceIds: string[];
}

export class UpdateShippingConfigDto {
  @ApiPropertyOptional({ description: 'placeId de Google de la dirección del local' })
  @IsOptional()
  @Matches(PLACE_ID)
  originPlaceId?: string;

  @ApiProperty({ type: [DistanceRingDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DistanceRingDto)
  rings: DistanceRingDto[];

  @ApiPropertyOptional({ type: PickupConfigDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PickupConfigDto)
  pickup?: PickupConfigDto;
}
