import { IsBoolean, IsOptional, IsString, IsNotEmpty } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateBuyerAddressDto {
  @ApiPropertyOptional({ description: 'Etiqueta de la dirección (Casa, Obra, etc.)' })
  @IsOptional()
  @IsString()
  label?: string;

  @ApiProperty({ description: 'Calle y número' })
  @IsString()
  @IsNotEmpty()
  street: string;

  @ApiProperty({ description: 'Ciudad' })
  @IsString()
  @IsNotEmpty()
  city: string;

  @ApiProperty({ description: 'Provincia' })
  @IsString()
  @IsNotEmpty()
  province: string;

  // ADR-028 (rev. 19/11): con el buscador de Google la ubicación sale de la
  // dirección; Google no siempre devuelve código postal.
  @ApiPropertyOptional({ description: 'Código postal' })
  @IsOptional()
  @IsString()
  postalCode?: string;

  @ApiPropertyOptional({ description: 'Piso / Depto / Referencias' })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ description: 'Marcar como dirección predeterminada' })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
