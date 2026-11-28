import { FleetType } from '../../users/entities/company.entity';
import { IsArray, IsEnum, IsNotEmpty, IsOptional, IsString, ValidateNested, IsNumber, Min, IsObject, Matches } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '../entities/order.entity';

class OrderDeliveryAddressDto {
  @ApiProperty({ description: 'Calle y número' })
  @IsString()
  street: string;

  @ApiProperty({ description: 'Ciudad' })
  @IsString()
  city: string;

  @ApiProperty({ description: 'Provincia' })
  @IsString()
  province: string;

  // Opcional: con placeId lo completa Google.
  @ApiPropertyOptional({ description: 'Código postal' })
  @IsOptional()
  @IsString()
  postalCode?: string;

  // ADR-028 (rev. 19/11): dirección elegida en el buscador de Google.
  @ApiPropertyOptional({ description: 'placeId de Google de la dirección' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{10,300}$/)
  placeId?: string;

  @ApiPropertyOptional({ description: 'Notas adicionales de entrega' })
  @IsOptional()
  @IsString()
  notes?: string;
}

class OrderItemDto {
  @ApiProperty({ description: 'ID del producto' })
  @IsString()
  @IsNotEmpty()
  productId: string;

  @ApiPropertyOptional({ description: 'ID de la variante' })
  @IsOptional()
  @IsString()
  variantId?: string;

  @ApiProperty({ description: 'Nombre del producto' })
  @IsString()
  @IsNotEmpty()
  productName: string;

  @ApiPropertyOptional({ description: 'SKU del producto' })
  @IsOptional()
  @IsString()
  productSku?: string;

  @ApiProperty({ description: 'Cantidad solicitada' })
  @IsNumber()
  @Min(1)
  quantity: number;

  @ApiProperty({ description: 'Precio unitario en centavos' })
  @IsNumber()
  @Min(0)
  unitPrice: number;

  @ApiPropertyOptional({ description: 'Porcentaje de descuento aplicado' })
  @IsOptional()
  @IsNumber()
  discountPercent?: number;

  @ApiPropertyOptional({ description: 'Notas del item' })
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateOrderDto {
  @ApiProperty({ description: 'ID del fabricante/empresa vendedora' })
  @IsString()
  @IsNotEmpty()
  companyId: string;

  @ApiProperty({ type: [OrderItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @ApiProperty({ description: 'Nombre del comprador' })
  @IsString()
  @IsNotEmpty()
  buyerName: string;

  @ApiProperty({ description: 'Email del comprador' })
  @IsString()
  @IsNotEmpty()
  buyerEmail: string;

  @ApiPropertyOptional({ description: 'Teléfono del comprador' })
  @IsOptional()
  @IsString()
  buyerPhone?: string;

  @ApiPropertyOptional({ description: 'Notas generales del pedido' })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ type: OrderDeliveryAddressDto })
  @ValidateNested()
  @Type(() => OrderDeliveryAddressDto)
  deliveryAddress: OrderDeliveryAddressDto;

  // Ver ADR-028: opción de envío elegida entre las de la zona del comprador.
  // Si la zona tiene una sola opción se puede omitir.
  @ApiPropertyOptional({ enum: FleetType, description: 'Opción de envío elegida (propia, tercerizada, retiro_local)' })
  @IsOptional()
  @IsEnum(FleetType)
  fleetType?: FleetType;

  @ApiPropertyOptional({ enum: PaymentMethod, description: 'Método de pago elegido. Default: Efectivo' })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;
}
