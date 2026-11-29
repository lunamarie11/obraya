import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../users/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../admin/guards/super-admin.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { DeliveryVerificationService } from './delivery-verification.service';
import { ReviewVerificationDto } from './dto/verification.dto';

// Ver ADR-030: revisión de la documentación de repartidores (solo SuperAdmin).
@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@Controller('admin/deliveries')
export class DeliveryVerificationAdminController {
  constructor(private readonly verification: DeliveryVerificationService) {}

  @Get(':id/verification')
  @ApiOperation({ summary: 'Datos y documentos que mandó el repartidor' })
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return this.verification.getForAdmin(id);
  }

  @Get(':id/documents/:docId/file')
  @ApiOperation({ summary: 'Archivo de un documento (privado, no tiene URL pública)' })
  async file(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('docId', ParseUUIDPipe) docId: string,
    @CurrentUser() admin: any,
    @Res() res: Response,
  ) {
    const { body, contentType, filename } = await this.verification.getDocumentFile(id, docId, admin.email);
    res.set({
      'Content-Type': contentType,
      'Content-Length': String(body.length),
      'Content-Disposition': `inline; filename="${filename}"`,
      // Documentos de identidad: que no quede copia en caches intermedios.
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(body);
  }

  @Post(':id/verification/review')
  @ApiOperation({ summary: 'Aprobar o rechazar (con motivo) la verificación' })
  async review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewVerificationDto,
    @CurrentUser() admin: any,
  ) {
    return this.verification.review(id, dto, admin.email);
  }
}
