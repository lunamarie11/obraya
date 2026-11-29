import { Body, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../users/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../admin/guards/super-admin.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { DeliveryEarningsService } from './delivery-earnings.service';
import { RegisterSettlementDto } from './dto/register-settlement.dto';

// Ver ADR-029: liquidación de repartidores independientes (solo SuperAdmin).
@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@Controller('admin/deliveries')
export class DeliveryPayoutsAdminController {
  constructor(private readonly earnings: DeliveryEarningsService) {}

  @Get('balances')
  @ApiOperation({ summary: 'Saldo de cada repartidor con sus datos de cobro' })
  async balances() {
    return this.earnings.listBalances();
  }

  @Get(':id/ledger')
  @ApiOperation({ summary: 'Movimientos de un repartidor' })
  async ledger(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
  ) {
    return this.earnings.ledger(id, page, limit);
  }

  @Post(':id/settlements')
  @ApiOperation({ summary: 'Registrar pago al repartidor, depósito de efectivo o ajuste' })
  async settle(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterSettlementDto,
    @CurrentUser() admin: any,
  ) {
    return this.earnings.registerSettlement(id, dto, admin.email);
  }
}
