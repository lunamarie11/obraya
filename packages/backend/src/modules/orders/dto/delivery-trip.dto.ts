import { IsLatitude, IsLongitude, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Ver ADR-032.
export class DeliverWithCodeDto {
  @ApiProperty({ description: 'Código de 4 dígitos que dicta el comprador' })
  @IsString()
  @MaxLength(10)
  code: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLatitude()
  lat?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLongitude()
  lng?: number;
}
