import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { Delivery } from './entities/delivery.entity';
import { DeliveryDocument } from './entities/delivery-document.entity';
import { PrivateStorageService } from './private-storage.service';
import { EmailService } from '../email/email.service';
import {
  DOCUMENT_LABELS,
  DeliveryDocumentType,
  DeliveryVerificationStatus,
  EXPIRING_DOCUMENTS,
  MAX_DOCUMENT_BYTES,
  MIN_AGE,
  ageOn,
  detectFileType,
  isValidCuil,
  requiredDocuments,
  todayAr,
} from './verification-rules';

export interface UploadedFileLike {
  buffer: Buffer;
  size: number;
  originalname?: string;
}

// Ver ADR-030: verificación de identidad de repartidores independientes.
@Injectable()
export class DeliveryVerificationService {
  private readonly logger = new Logger(DeliveryVerificationService.name);

  constructor(
    @InjectRepository(Delivery)
    private readonly deliveryRepo: Repository<Delivery>,
    @InjectRepository(DeliveryDocument)
    private readonly documentRepo: Repository<DeliveryDocument>,
    private readonly storage: PrivateStorageService,
    private readonly emailService: EmailService,
    private readonly config: ConfigService,
  ) {}

  // ── Lado repartidor ───────────────────────────────────────────────────────

  async getStatus(deliveryId: string, now = new Date()) {
    const delivery = await this.findDelivery(deliveryId);
    const documents = await this.documentRepo.find({ where: { deliveryId } });
    return this.buildStatus(delivery, documents, now);
  }

  async updateDetails(deliveryId: string, input: { birthDate: string; cuil: string }, now = new Date()) {
    const delivery = await this.findDelivery(deliveryId);
    this.assertEditable(delivery);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.birthDate) || Number.isNaN(Date.parse(input.birthDate))) {
      throw new BadRequestException('Fecha de nacimiento inválida');
    }
    if (ageOn(input.birthDate, now) < MIN_AGE) {
      throw new BadRequestException(`Para repartir en ObraYa tenés que tener ${MIN_AGE} años o más`);
    }
    if (ageOn(input.birthDate, now) > 100) throw new BadRequestException('Fecha de nacimiento inválida');
    const cuil = input.cuil.replace(/\D/g, '');
    if (!isValidCuil(cuil)) throw new BadRequestException('El CUIL no es válido. Revisá los 11 números');

    await this.deliveryRepo.update(deliveryId, {
      birthDate: input.birthDate,
      cuil,
      ...this.backToReviewIfApproved(delivery),
    });
    return this.getStatus(deliveryId, now);
  }

  async uploadDocument(
    deliveryId: string,
    type: DeliveryDocumentType,
    file: UploadedFileLike | undefined,
    expiresAt: string | undefined,
    now = new Date(),
  ) {
    const delivery = await this.findDelivery(deliveryId);
    this.assertEditable(delivery);

    if (!Object.values(DeliveryDocumentType).includes(type)) throw new BadRequestException('Tipo de documento inválido');
    if (!requiredDocuments(delivery.vehicleType).includes(type)) {
      throw new BadRequestException(`${DOCUMENT_LABELS[type]} no se pide para tu tipo de vehículo`);
    }
    if (!file?.buffer?.length) throw new BadRequestException('Falta el archivo');
    if (file.size > MAX_DOCUMENT_BYTES) throw new BadRequestException('El archivo supera los 8 MB');
    const detected = detectFileType(file.buffer);
    if (!detected) throw new BadRequestException('Formato no admitido: subí una foto (JPG, PNG, WEBP) o un PDF');

    let expires: string | null = null;
    if (EXPIRING_DOCUMENTS.includes(type)) {
      if (!expiresAt || !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || Number.isNaN(Date.parse(expiresAt))) {
        throw new BadRequestException(`Indicá la fecha de vencimiento de ${DOCUMENT_LABELS[type].toLowerCase()}`);
      }
      if (expiresAt <= todayAr(now)) throw new BadRequestException(`${DOCUMENT_LABELS[type]}: ya venció. Subí el vigente`);
      expires = expiresAt;
    }

    const key = `deliveries/${deliveryId}/${type}/${uuidv4()}.${detected.ext}`;
    await this.storage.put(key, file.buffer, detected.mime);

    const previous = await this.documentRepo.findOne({ where: { deliveryId, type } });
    const doc = this.documentRepo.create({
      ...(previous ? { id: previous.id } : {}),
      deliveryId,
      type,
      storageKey: key,
      contentType: detected.mime,
      sizeBytes: file.size,
      originalName: file.originalname?.slice(0, 255) ?? null,
      expiresAt: expires,
      uploadedAt: now,
    });
    await this.documentRepo.save(doc);
    if (previous) await this.storage.delete(previous.storageKey);

    const back = this.backToReviewIfApproved(delivery);
    if (Object.keys(back).length) await this.deliveryRepo.update(deliveryId, back);

    return this.getStatus(deliveryId, now);
  }

  async submit(deliveryId: string, now = new Date()) {
    const delivery = await this.findDelivery(deliveryId);
    if (delivery.verificationStatus === DeliveryVerificationStatus.IN_REVIEW) {
      throw new ConflictException('Tu documentación ya está en revisión');
    }
    if (delivery.verificationStatus === DeliveryVerificationStatus.APPROVED) {
      throw new ConflictException('Tu cuenta ya está aprobada');
    }
    const documents = await this.documentRepo.find({ where: { deliveryId } });
    const status = this.buildStatus(delivery, documents, now);
    if (status.missing.length) {
      throw new BadRequestException(`Falta completar: ${status.missing.join(', ')}`);
    }

    await this.deliveryRepo.update(deliveryId, {
      verificationStatus: DeliveryVerificationStatus.IN_REVIEW,
      verificationSubmittedAt: now,
      verificationRejectionReason: null,
    });

    const adminEmail = this.config.get<string>('ADMIN_NOTIFICATION_EMAIL');
    if (adminEmail) {
      this.emailService
        .sendDeliveryVerificationSubmittedAlert(adminEmail, `${delivery.firstName} ${delivery.lastName}`, delivery.email)
        .catch((err) => this.logger.warn(`No se pudo avisar la verificación pendiente: ${(err as Error).message}`));
    }
    return this.getStatus(deliveryId, now);
  }

  // ── Bloqueo de pedidos (lo usa OrdersService) ─────────────────────────────

  // null = puede tomar pedidos; si no, el motivo que se le muestra.
  async orderBlockReason(deliveryId: string, now = new Date()): Promise<string | null> {
    const delivery = await this.deliveryRepo.findOne({
      where: { id: deliveryId },
      select: ['id', 'verificationStatus', 'vehicleType'],
    });
    if (!delivery) return 'Repartidor no encontrado';
    if (delivery.verificationStatus !== DeliveryVerificationStatus.APPROVED) {
      return delivery.verificationStatus === DeliveryVerificationStatus.IN_REVIEW
        ? 'Tu documentación está en revisión. Te avisamos por mail cuando esté aprobada'
        : 'Para tomar pedidos primero tenés que verificar tu identidad';
    }
    const required = requiredDocuments(delivery.vehicleType).filter((t) => EXPIRING_DOCUMENTS.includes(t));
    if (!required.length) return null;
    const docs = await this.documentRepo.find({ where: { deliveryId }, select: ['type', 'expiresAt'] });
    const today = todayAr(now);
    for (const type of required) {
      const doc = docs.find((d) => d.type === type);
      if (!doc?.expiresAt || doc.expiresAt <= today) {
        return `${DOCUMENT_LABELS[type]}: venció. Subí el vigente para seguir tomando pedidos`;
      }
    }
    return null;
  }

  // ── Lado ObraYa (SuperAdmin) ──────────────────────────────────────────────

  async getForAdmin(deliveryId: string, now = new Date()) {
    const delivery = await this.findDelivery(deliveryId);
    const documents = await this.documentRepo.find({ where: { deliveryId } });
    return {
      ...this.buildStatus(delivery, documents, now),
      delivery: {
        id: delivery.id,
        firstName: delivery.firstName,
        lastName: delivery.lastName,
        email: delivery.email,
        phone: delivery.phone,
        licensePlate: delivery.licensePlate,
        createdAt: delivery.createdAt,
      },
      verifiedAt: delivery.verifiedAt,
      verifiedBy: delivery.verifiedBy,
    };
  }

  async getDocumentFile(deliveryId: string, documentId: string, viewer: string) {
    const doc = await this.documentRepo.findOne({ where: { id: documentId, deliveryId } });
    if (!doc) throw new NotFoundException('Documento no encontrado');
    const body = await this.storage.get(doc.storageKey);
    // Datos personales (Ley 25.326): queda registro de quién vio qué.
    this.logger.log(`Documento ${doc.type} del repartidor ${deliveryId} visto por ${viewer}`);
    return { body, contentType: doc.contentType, filename: `${doc.type}.${doc.storageKey.split('.').pop()}` };
  }

  async review(
    deliveryId: string,
    input: { decision: 'approve' | 'reject'; reason?: string },
    reviewer: string,
    now = new Date(),
  ) {
    const delivery = await this.findDelivery(deliveryId);
    if (input.decision === 'approve') {
      if (delivery.verificationStatus !== DeliveryVerificationStatus.IN_REVIEW) {
        throw new ConflictException('Solo se puede aprobar una verificación que está en revisión');
      }
      const documents = await this.documentRepo.find({ where: { deliveryId } });
      const status = this.buildStatus(delivery, documents, now);
      if (status.missing.length) {
        throw new BadRequestException(`No se puede aprobar: falta ${status.missing.join(', ')}`);
      }
      await this.deliveryRepo.update(deliveryId, {
        verificationStatus: DeliveryVerificationStatus.APPROVED,
        verificationRejectionReason: null,
        verifiedAt: now,
        verifiedBy: reviewer,
      });
      this.emailService
        .sendDeliveryVerificationApprovedEmail(delivery.email, delivery.firstName)
        .catch((err) => this.logger.warn(`No se pudo avisar la aprobación: ${(err as Error).message}`));
    } else {
      const reason = input.reason?.trim();
      if (!reason) throw new BadRequestException('Indicá el motivo del rechazo: el repartidor lo va a ver');
      if (
        delivery.verificationStatus !== DeliveryVerificationStatus.IN_REVIEW &&
        delivery.verificationStatus !== DeliveryVerificationStatus.APPROVED
      ) {
        throw new ConflictException('Solo se puede rechazar una verificación en revisión o aprobada');
      }
      // Rechazar a un aprobado = suspenderlo (deja de ver pedidos).
      await this.deliveryRepo.update(deliveryId, {
        verificationStatus: DeliveryVerificationStatus.REJECTED,
        verificationRejectionReason: reason.slice(0, 500),
        verifiedAt: now,
        verifiedBy: reviewer,
      });
      this.emailService
        .sendDeliveryVerificationRejectedEmail(delivery.email, delivery.firstName, reason)
        .catch((err) => this.logger.warn(`No se pudo avisar el rechazo: ${(err as Error).message}`));
    }
    return this.getForAdmin(deliveryId, now);
  }

  // ── Internos ──────────────────────────────────────────────────────────────

  private async findDelivery(deliveryId: string): Promise<Delivery> {
    const delivery = await this.deliveryRepo.findOne({ where: { id: deliveryId } });
    if (!delivery) throw new NotFoundException('Repartidor no encontrado');
    return delivery;
  }

  // Mientras ObraYa revisa, no se cambia nada (se revisaría otra cosa).
  private assertEditable(delivery: Delivery) {
    if (delivery.verificationStatus === DeliveryVerificationStatus.IN_REVIEW) {
      throw new ConflictException('Tu documentación está en revisión: esperá la respuesta para cambiarla');
    }
  }

  // Cambiar datos o documentos de un repartidor aprobado lo vuelve a revisión.
  private backToReviewIfApproved(delivery: Delivery): Partial<Delivery> {
    return delivery.verificationStatus === DeliveryVerificationStatus.APPROVED
      ? { verificationStatus: DeliveryVerificationStatus.IN_REVIEW, verificationSubmittedAt: new Date() }
      : {};
  }

  private buildStatus(delivery: Delivery, documents: DeliveryDocument[], now: Date) {
    const today = todayAr(now);
    const requirements = requiredDocuments(delivery.vehicleType).map((type) => {
      const doc = documents.find((d) => d.type === type);
      const needsExpiry = EXPIRING_DOCUMENTS.includes(type);
      return {
        type,
        label: DOCUMENT_LABELS[type],
        needsExpiry,
        document: doc
          ? {
              id: doc.id,
              contentType: doc.contentType,
              sizeBytes: doc.sizeBytes,
              originalName: doc.originalName,
              expiresAt: doc.expiresAt,
              expired: needsExpiry && (!doc.expiresAt || doc.expiresAt <= today),
              uploadedAt: doc.uploadedAt,
            }
          : null,
      };
    });

    const missing: string[] = [];
    if (!delivery.birthDate) missing.push('fecha de nacimiento');
    if (!delivery.cuil) missing.push('CUIL');
    for (const r of requirements) {
      if (!r.document) missing.push(r.label);
      else if (r.document.expired) missing.push(`${r.label} vigente`);
    }

    return {
      status: delivery.verificationStatus,
      rejectionReason: delivery.verificationRejectionReason,
      submittedAt: delivery.verificationSubmittedAt,
      vehicleType: delivery.vehicleType,
      birthDate: delivery.birthDate,
      cuil: delivery.cuil,
      requirements,
      missing,
      canSubmit:
        missing.length === 0 &&
        (delivery.verificationStatus === DeliveryVerificationStatus.PENDING ||
          delivery.verificationStatus === DeliveryVerificationStatus.REJECTED),
    };
  }
}
