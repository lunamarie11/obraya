import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  ParseEnumPipe,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { SendMessageDto } from './dto/send-message.dto';
import { OrderQueryDto } from './dto/order-query.dto';
import { JwtAuthGuard } from '../users/guards/jwt-auth.guard';
import { RolesGuard } from '../users/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../users/entities/company-user.entity';

@ApiTags('orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @ApiOperation({ summary: 'Listar pedidos con filtros' })
  async findAll(@CurrentUser() user: any, @Query() query: OrderQueryDto) {
    return this.ordersService.findAll(user.companyId, query, user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle de pedido con items y mensajes' })
  async findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.ordersService.findOne(id, user.companyId);
  }

  @Put(':id/status')
  @ApiOperation({ summary: 'Cambiar estado del pedido (valida transiciones)' })
  @Roles(UserRole.ADMIN, UserRole.LOGISTICA, UserRole.VENDEDOR)
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
    @CurrentUser() user: any,
  ) {
    return this.ordersService.updateStatus(
      id,
      user.companyId,
      dto,
      user.id,
      `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim(),
      user.role,
    );
  }

  @Post(':id/claim')
  @ApiOperation({ summary: 'Reclamar un pedido Despachado sin repartidor asignado (ver ADR-017)' })
  @Roles(UserRole.ADMIN, UserRole.LOGISTICA)
  async claim(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.ordersService.claimOrder(id, user.companyId, user.id);
  }

  @Put(':id/unassign')
  @ApiOperation({ summary: 'Liberar un pedido asignado sin cambiar su estado' })
  @Roles(UserRole.ADMIN, UserRole.LOGISTICA)
  async unassign(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.ordersService.unassignOrder(id, user.companyId, user.id, user.role);
  }

  @Post(':id/messages')
  @ApiOperation({ summary: 'Enviar mensaje al comprador' })
  @Roles(UserRole.ADMIN, UserRole.LOGISTICA, UserRole.VENDEDOR)
  async sendMessage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
    @CurrentUser() user: any,
  ) {
    return this.ordersService.sendMessage(
      id,
      user.companyId,
      dto,
      user.id,
      `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim(),
    );
  }

  @Get(':id/messages')
  @ApiOperation({ summary: 'Ver historial de mensajes del pedido' })
  async getMessages(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    const order = await this.ordersService.findOne(id, user.companyId);
    return order.messages;
  }

  @Post()
  @ApiOperation({ summary: 'Crear un nuevo pedido' })
  async create(@Body() dto: CreateOrderDto, @CurrentUser() user: any) {
    return this.ordersService.create(user.companyId, user.id, dto);
  }

  // ── ADR-032: entrega fallida y prueba de entrega ─────────────────────────

  @Put(':id/delivery-returned')
  @ApiOperation({ summary: 'El local recibió la mercadería de una entrega fallida' })
  @Roles(UserRole.ADMIN, UserRole.LOGISTICA, UserRole.VENDEDOR)
  async deliveryReturned(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.ordersService.markReturnedByCompany(id, user.companyId, user.id, `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim());
  }

  @Put(':id/redispatch')
  @ApiOperation({ summary: 'Volver a despachar un pedido devuelto (lo toma otro repartidor)' })
  @Roles(UserRole.ADMIN, UserRole.LOGISTICA, UserRole.VENDEDOR)
  async redispatch(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.ordersService.redispatch(id, user.companyId, user.id, `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim());
  }

  @Get(':id/delivery-photos/:kind')
  @ApiOperation({ summary: 'Foto de la entrega o de la entrega fallida (privada)' })
  @Roles(UserRole.ADMIN, UserRole.LOGISTICA, UserRole.VENDEDOR, UserRole.SUPER_ADMIN)
  async deliveryPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', new ParseEnumPipe(['proof', 'failure'])) kind: 'proof' | 'failure',
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    const { body, contentType } = await this.ordersService.getDeliveryPhoto(id, user, kind);
    res.set({ 'Content-Type': contentType, 'Content-Length': String(body.length), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.send(body);
  }
}
