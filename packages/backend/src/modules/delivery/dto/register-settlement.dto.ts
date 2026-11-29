import { IsIn, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Ver ADR-029: pago de ObraYa al repartidor, depósito del efectivo cobrado
// o ajuste manual (este último con signo y motivo obligatorio).
export class RegisterSettlementDto {
  @ApiProperty({ enum: ['payout', 'cash_deposit', 'adjustment'] })
  @IsIn(['payout', 'cash_deposit', 'adjustment'])
  kind: 'payout' | 'cash_deposit' | 'adjustment';

  @ApiProperty({ description: 'Centavos de ARS' })
  @IsInt()
  amount: number;

  @ApiPropertyOptional({ description: 'Nº de operación de la transferencia/depósito' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string;

  @ApiPropertyOptional({ description: 'Motivo (obligatorio en ajustes)' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;
}
