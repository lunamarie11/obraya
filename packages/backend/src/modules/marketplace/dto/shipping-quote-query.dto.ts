import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

// Ver ADR-012 y ADR-028 (rev. 19/11): se cotiza con la dirección elegida en
// el buscador de Google (placeId). postalCode queda para zonas viejas.
export class ShippingQuoteQueryDto {
  @ApiPropertyOptional({ description: 'placeId de Google de la dirección de entrega' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{10,300}$/)
  placeId?: string;

  @ApiPropertyOptional({ description: 'Dirección en texto (si no hay placeId)' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional({ description: 'Código postal de entrega (zonas viejas)' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  postalCode?: string;
}
