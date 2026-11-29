import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Ver ADR-030.
export class UpdateVerificationDetailsDto {
  @ApiProperty({ description: 'Fecha de nacimiento (YYYY-MM-DD)' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Fecha de nacimiento inválida' })
  birthDate: string;

  @ApiProperty({ description: 'CUIL (con o sin guiones)' })
  @IsString()
  @MaxLength(13)
  cuil: string;
}

export class ReviewVerificationDto {
  @ApiProperty({ enum: ['approve', 'reject'] })
  @IsIn(['approve', 'reject'])
  decision: 'approve' | 'reject';

  @ApiPropertyOptional({ description: 'Motivo (obligatorio al rechazar; lo ve el repartidor)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
