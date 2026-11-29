import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { DeliveryVerificationService } from '../delivery-verification.service';
import {
  DeliveryDocumentType as T,
  DeliveryVerificationStatus as S,
  ageOn,
  detectFileType,
  isValidCuil,
  requiredDocuments,
} from '../verification-rules';
import { VehicleType } from '../../logistics/entities/driver.entity';

// Ver ADR-030.
const NOW = new Date('2026-11-29T15:00:00Z');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]);
const PDF = Buffer.from('%PDF-1.7 ...');
const VALID_CUIL = '20123456786';

function setup(deliveryOver: Record<string, unknown> = {}, docs: any[] = []) {
  const delivery: any = {
    id: 'del-1',
    firstName: 'Ana',
    lastName: 'Pérez',
    email: 'ana@test.com',
    vehicleType: VehicleType.MOTO,
    verificationStatus: S.PENDING,
    birthDate: null,
    cuil: null,
    ...deliveryOver,
  };
  let documents = [...docs];
  const deliveryRepo = {
    findOne: jest.fn(async () => ({ ...delivery })),
    update: jest.fn(async (_id, patch) => Object.assign(delivery, patch)),
  };
  const documentRepo = {
    find: jest.fn(async () => documents),
    findOne: jest.fn(async ({ where }) => documents.find((d) => d.type === where.type && (!where.id || d.id === where.id)) ?? null),
    create: jest.fn((d) => d),
    save: jest.fn(async (d) => {
      documents = documents.filter((x) => x.type !== d.type).concat({ id: d.id ?? `doc-${d.type}`, ...d });
      return d;
    }),
  };
  const storage = { put: jest.fn(), get: jest.fn(async () => Buffer.from('x')), delete: jest.fn() };
  const email = {
    sendDeliveryVerificationSubmittedAlert: jest.fn().mockResolvedValue(undefined),
    sendDeliveryVerificationApprovedEmail: jest.fn().mockResolvedValue(undefined),
    sendDeliveryVerificationRejectedEmail: jest.fn().mockResolvedValue(undefined),
  };
  const config = { get: (k: string) => (k === 'ADMIN_NOTIFICATION_EMAIL' ? 'ops@obraya.com.ar' : undefined) };
  const service = new DeliveryVerificationService(
    deliveryRepo as any,
    documentRepo as any,
    storage as any,
    email as any,
    config as any,
  );
  return { service, delivery, deliveryRepo, documentRepo, storage, email, docs: () => documents };
}

const doc = (type: T, expiresAt: string | null = null) => ({
  id: `doc-${type}`,
  deliveryId: 'del-1',
  type,
  storageKey: `deliveries/del-1/${type}/old.jpg`,
  contentType: 'image/jpeg',
  sizeBytes: 10,
  expiresAt,
  uploadedAt: NOW,
});
const allMotoDocs = (licenseExp = '2028-01-01', insuranceExp = '2027-06-30') => [
  doc(T.DNI_FRONT),
  doc(T.DNI_BACK),
  doc(T.SELFIE),
  doc(T.DRIVER_LICENSE, licenseExp),
  doc(T.VEHICLE_INSURANCE, insuranceExp),
];

describe('reglas de verificación', () => {
  it('a vehículos a motor se les pide licencia y seguro; a bici y a pie, no', () => {
    expect(requiredDocuments(VehicleType.MOTO)).toEqual([T.DNI_FRONT, T.DNI_BACK, T.SELFIE, T.DRIVER_LICENSE, T.VEHICLE_INSURANCE]);
    expect(requiredDocuments(VehicleType.CAMION)).toContain(T.DRIVER_LICENSE);
    expect(requiredDocuments(VehicleType.BICICLETA)).toEqual([T.DNI_FRONT, T.DNI_BACK, T.SELFIE]);
    expect(requiredDocuments(VehicleType.A_PIE)).not.toContain(T.VEHICLE_INSURANCE);
  });

  it('valida el dígito verificador del CUIL', () => {
    expect(isValidCuil(VALID_CUIL)).toBe(true);
    expect(isValidCuil('20123456787')).toBe(false);
    expect(isValidCuil('30123456786')).toBe(false); // 30 es CUIT de empresa
    expect(isValidCuil('2012345678')).toBe(false);
  });

  it('calcula la edad cumplida', () => {
    expect(ageOn('2008-11-29', NOW)).toBe(18);
    expect(ageOn('2008-11-30', NOW)).toBe(17);
  });

  it('reconoce el tipo de archivo por su contenido, no por el nombre', () => {
    expect(detectFileType(JPG)?.mime).toBe('image/jpeg');
    expect(detectFileType(PDF)?.mime).toBe('application/pdf');
    expect(detectFileType(Buffer.from('<html><script>'))).toBeNull();
  });
});

describe('DeliveryVerificationService', () => {
  describe('datos personales', () => {
    it('rechaza menores de 18 y CUIL inválido; guarda los válidos', async () => {
      const { service, delivery } = setup();
      await expect(service.updateDetails('del-1', { birthDate: '2009-01-01', cuil: VALID_CUIL }, NOW)).rejects.toThrow('18 años');
      await expect(service.updateDetails('del-1', { birthDate: '1990-05-10', cuil: '20-12345678-7' }, NOW)).rejects.toThrow('CUIL');
      await service.updateDetails('del-1', { birthDate: '1990-05-10', cuil: '20-12345678-6' }, NOW);
      expect(delivery.cuil).toBe(VALID_CUIL);
      expect(delivery.birthDate).toBe('1990-05-10');
    });
  });

  describe('subida de documentos', () => {
    it('guarda en el almacenamiento privado y reemplaza (y borra) el anterior', async () => {
      const { service, storage, docs } = setup({}, [doc(T.DNI_FRONT)]);
      await service.uploadDocument('del-1', T.DNI_FRONT, { buffer: JPG, size: JPG.length, originalname: 'dni.jpg' }, undefined, NOW);
      expect(storage.put).toHaveBeenCalledWith(expect.stringMatching(/^deliveries\/del-1\/dni_front\/.+\.jpg$/), JPG, 'image/jpeg');
      expect(storage.delete).toHaveBeenCalledWith('deliveries/del-1/dni_front/old.jpg');
      expect(docs().filter((d) => d.type === T.DNI_FRONT)).toHaveLength(1);
    });

    it('rechaza archivos que no son imagen o PDF, aunque se llamen .jpg', async () => {
      const { service, storage } = setup();
      const fake = Buffer.from('<html>no soy una foto</html>');
      await expect(
        service.uploadDocument('del-1', T.DNI_FRONT, { buffer: fake, size: fake.length, originalname: 'dni.jpg' }, undefined, NOW),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(storage.put).not.toHaveBeenCalled();
    });

    it('rechaza archivos de más de 8 MB', async () => {
      const { service } = setup();
      await expect(
        service.uploadDocument('del-1', T.DNI_FRONT, { buffer: JPG, size: 9 * 1024 * 1024 }, undefined, NOW),
      ).rejects.toThrow('8 MB');
    });

    it('licencia: exige vencimiento futuro', async () => {
      const { service } = setup();
      const f = { buffer: PDF, size: PDF.length };
      await expect(service.uploadDocument('del-1', T.DRIVER_LICENSE, f, undefined, NOW)).rejects.toThrow('vencimiento');
      await expect(service.uploadDocument('del-1', T.DRIVER_LICENSE, f, '2026-11-29', NOW)).rejects.toThrow('ya venció');
      const res = await service.uploadDocument('del-1', T.DRIVER_LICENSE, f, '2030-01-01', NOW);
      expect(res.requirements.find((r) => r.type === T.DRIVER_LICENSE)?.document?.expiresAt).toBe('2030-01-01');
    });

    it('a un ciclista no le acepta licencia', async () => {
      const { service } = setup({ vehicleType: VehicleType.BICICLETA });
      await expect(
        service.uploadDocument('del-1', T.DRIVER_LICENSE, { buffer: PDF, size: PDF.length }, '2030-01-01', NOW),
      ).rejects.toThrow('no se pide');
    });

    it('en revisión no se puede cambiar nada', async () => {
      const { service } = setup({ verificationStatus: S.IN_REVIEW });
      await expect(
        service.uploadDocument('del-1', T.DNI_FRONT, { buffer: JPG, size: JPG.length }, undefined, NOW),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('si un aprobado reemplaza un documento, vuelve a revisión', async () => {
      const { service, delivery } = setup({ verificationStatus: S.APPROVED, birthDate: '1990-01-01', cuil: VALID_CUIL }, allMotoDocs());
      await service.uploadDocument('del-1', T.VEHICLE_INSURANCE, { buffer: PDF, size: PDF.length }, '2027-12-31', NOW);
      expect(delivery.verificationStatus).toBe(S.IN_REVIEW);
    });
  });

  describe('envío a revisión', () => {
    it('no deja mandar con datos o documentos faltantes', async () => {
      const { service } = setup({ birthDate: '1990-01-01' }, [doc(T.DNI_FRONT)]);
      await expect(service.submit('del-1', NOW)).rejects.toThrow(/CUIL.*DNI \(dorso\)/);
    });

    it('completo: pasa a revisión y avisa a ObraYa', async () => {
      const { service, delivery, email } = setup({ birthDate: '1990-01-01', cuil: VALID_CUIL }, allMotoDocs());
      const res = await service.submit('del-1', NOW);
      expect(delivery.verificationStatus).toBe(S.IN_REVIEW);
      expect(res.canSubmit).toBe(false);
      expect(email.sendDeliveryVerificationSubmittedAlert).toHaveBeenCalledWith('ops@obraya.com.ar', 'Ana Pérez', 'ana@test.com');
    });

    it('un documento vencido cuenta como faltante', async () => {
      const { service } = setup({ birthDate: '1990-01-01', cuil: VALID_CUIL }, allMotoDocs('2026-11-01'));
      await expect(service.submit('del-1', NOW)).rejects.toThrow('Licencia de conducir vigente');
    });
  });

  describe('bloqueo para tomar pedidos', () => {
    it('pendiente, en revisión o rechazado: bloqueado', async () => {
      for (const status of [S.PENDING, S.IN_REVIEW, S.REJECTED]) {
        const { service } = setup({ verificationStatus: status });
        expect(await service.orderBlockReason('del-1', NOW)).toEqual(expect.any(String));
      }
    });

    it('aprobado y con todo vigente: puede', async () => {
      const { service } = setup({ verificationStatus: S.APPROVED }, allMotoDocs());
      expect(await service.orderBlockReason('del-1', NOW)).toBeNull();
    });

    it('aprobado pero con el seguro vencido: bloqueado hasta que suba el nuevo', async () => {
      const { service } = setup({ verificationStatus: S.APPROVED }, allMotoDocs('2028-01-01', '2026-11-28'));
      expect(await service.orderBlockReason('del-1', NOW)).toMatch(/Seguro del vehículo: venció/);
    });

    it('ciclista aprobado no depende de vencimientos', async () => {
      const { service } = setup({ verificationStatus: S.APPROVED, vehicleType: VehicleType.BICICLETA });
      expect(await service.orderBlockReason('del-1', NOW)).toBeNull();
    });
  });

  describe('revisión de ObraYa', () => {
    it('aprueba solo lo que está en revisión y avisa al repartidor', async () => {
      const ok = setup({ verificationStatus: S.IN_REVIEW, birthDate: '1990-01-01', cuil: VALID_CUIL }, allMotoDocs());
      await ok.service.review('del-1', { decision: 'approve' }, 'admin@obraya.com.ar', NOW);
      expect(ok.delivery.verificationStatus).toBe(S.APPROVED);
      expect(ok.delivery.verifiedBy).toBe('admin@obraya.com.ar');
      expect(ok.email.sendDeliveryVerificationApprovedEmail).toHaveBeenCalledWith('ana@test.com', 'Ana');

      const pending = setup({ verificationStatus: S.PENDING });
      await expect(pending.service.review('del-1', { decision: 'approve' }, 'a', NOW)).rejects.toBeInstanceOf(ConflictException);
    });

    it('rechazar exige motivo y se lo manda al repartidor', async () => {
      const { service, delivery, email } = setup({ verificationStatus: S.IN_REVIEW });
      await expect(service.review('del-1', { decision: 'reject' }, 'a', NOW)).rejects.toThrow('motivo');
      await service.review('del-1', { decision: 'reject', reason: 'La selfie está borrosa' }, 'a', NOW);
      expect(delivery.verificationStatus).toBe(S.REJECTED);
      expect(delivery.verificationRejectionReason).toBe('La selfie está borrosa');
      expect(email.sendDeliveryVerificationRejectedEmail).toHaveBeenCalledWith('ana@test.com', 'Ana', 'La selfie está borrosa');
    });

    it('rechazar a un aprobado lo suspende', async () => {
      const { service, delivery } = setup({ verificationStatus: S.APPROVED });
      await service.review('del-1', { decision: 'reject', reason: 'Denuncia de un comprador' }, 'a', NOW);
      expect(delivery.verificationStatus).toBe(S.REJECTED);
    });

    it('archivo de otro repartidor o inexistente: 404', async () => {
      const { service } = setup({}, [doc(T.DNI_FRONT)]);
      await expect(service.getDocumentFile('del-1', 'no-existe', 'a')).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
