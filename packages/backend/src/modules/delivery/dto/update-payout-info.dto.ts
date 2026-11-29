import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Ver ADR-029: datos para que ObraYa le transfiera sus ganancias al
// repartidor. Hace falta CBU/CVU o alias (al menos uno).
export class UpdatePayoutInfoDto {
  @ApiProperty({ description: 'CUIL sin guiones (11 dígitos)' })
  @Matches(/^\d{11}$/, { message: 'El CUIL tiene que tener 11 números, sin guiones' })
  cuil: string;

  @ApiProperty({ description: 'Titular de la cuenta' })
  @IsString()
  @IsNotEmpty({ message: 'Falta el titular de la cuenta' })
  @MaxLength(150)
  holderName: string;

  @ApiPropertyOptional({ description: 'CBU o CVU (22 dígitos)' })
  @IsOptional()
  @ValidateIf((o) => !!o.cbu)
  @Matches(/^\d{22}$/, { message: 'El CBU/CVU tiene que tener 22 números' })
  cbu?: string;

  @ApiPropertyOptional({ description: 'Alias de la cuenta' })
  @IsOptional()
  @ValidateIf((o) => !!o.alias)
  @Matches(/^[A-Za-z0-9.-]{6,20}$/, { message: 'El alias tiene entre 6 y 20 caracteres (letras, números, punto o guion)' })
  alias?: string;
}
