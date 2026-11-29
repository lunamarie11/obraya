import { IsBoolean, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

// Ver ADR-031: suscripción Web Push tal como la da el navegador
// (PushSubscription.toJSON()).
class PushKeysDto {
  @ApiProperty()
  @IsString()
  @MaxLength(200)
  p256dh: string;

  @ApiProperty()
  @IsString()
  @MaxLength(100)
  auth: string;
}

export class PushSubscriptionDto {
  @ApiProperty()
  @IsString()
  @MaxLength(2000)
  endpoint: string;

  @ApiProperty({ type: PushKeysDto })
  @ValidateNested()
  @Type(() => PushKeysDto)
  keys: PushKeysDto;
}

export class RemovePushSubscriptionDto {
  @ApiProperty()
  @IsString()
  @MaxLength(2000)
  endpoint: string;
}

export class UpdateAvailabilityDto {
  @ApiProperty({ description: 'true = conectado (recibe avisos de pedidos)' })
  @IsBoolean()
  available: boolean;
}

// ADR-034: ExponentPushToken[...] de la app nativa.
export class NativePushTokenDto {
  @ApiProperty({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  token?: string | null;
}
