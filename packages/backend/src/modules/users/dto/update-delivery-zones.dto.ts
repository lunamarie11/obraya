import {
  IsString,
  IsNotEmpty,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  Min,
  MaxLength,
  ArrayMinSize,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FleetType } from '../entities/company.entity';

// Ver ADR-028: cada zona ofrece una o varias opciones de envío.
class DeliveryOptionDto {
  @ApiProperty({ enum: FleetType })
  @IsEnum(FleetType)
  type: FleetType;

  @ApiProperty({ description: 'Centavos de ARS' })
  @IsInt()
  @Min(0)
  shippingCost: number;

  @ApiProperty()
  @IsInt()
  @Min(0)
  promisedHours: number;

  @ApiPropertyOptional({ description: 'Solo retiro: dirección donde se retira' })
  @ValidateIf((o) => o.type === FleetType.RETIRO_LOCAL)
  @IsString()
  @IsNotEmpty({ message: 'El retiro en el local necesita la dirección de retiro' })
  @MaxLength(300)
  pickupAddress?: string;

  @ApiPropertyOptional({ description: 'Solo retiro: días y horario, ej. "Lun a Vie 8 a 17"' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  pickupHours?: string;
}

class DeliveryZoneDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  id: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name: string;

  // Bug #11 (QA 18/11): una zona sin códigos postales nunca matchea.
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Cada zona necesita al menos un código postal' })
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  zipCodes: string[];

  @ApiProperty({ type: [DeliveryOptionDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Cada zona necesita al menos una opción de envío' })
  @ValidateNested({ each: true })
  @Type(() => DeliveryOptionDto)
  options: DeliveryOptionDto[];
}

// Endpoint separado de UpdateCompanyDto: permite que Logistica configure
// zonas de entrega (spec: "Logistica: procesa pedidos y configura
// entregas") sin poder tocar datos bancarios/perfil, que siguen siendo
// Admin-only (ver ADR-016).
export class UpdateDeliveryZonesDto {
  @ApiProperty({ type: [DeliveryZoneDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DeliveryZoneDto)
  deliveryZones: DeliveryZoneDto[];
}
