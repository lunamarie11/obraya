import { VehicleType } from '../logistics/entities/driver.entity';

// Ver ADR-030: qué documentación se le pide a cada repartidor independiente.

export enum DeliveryVerificationStatus {
  PENDING = 'pending', // todavía no mandó todo
  IN_REVIEW = 'in_review', // lo mandó, ObraYa revisa
  APPROVED = 'approved', // puede tomar pedidos
  REJECTED = 'rejected', // rechazado con motivo, puede corregir y reenviar
}

export enum DeliveryDocumentType {
  DNI_FRONT = 'dni_front',
  DNI_BACK = 'dni_back',
  SELFIE = 'selfie',
  DRIVER_LICENSE = 'driver_license',
  VEHICLE_INSURANCE = 'vehicle_insurance',
}

export const DOCUMENT_LABELS: Record<DeliveryDocumentType, string> = {
  [DeliveryDocumentType.DNI_FRONT]: 'DNI (frente)',
  [DeliveryDocumentType.DNI_BACK]: 'DNI (dorso)',
  [DeliveryDocumentType.SELFIE]: 'Selfie sosteniendo tu DNI',
  [DeliveryDocumentType.DRIVER_LICENSE]: 'Licencia de conducir',
  [DeliveryDocumentType.VEHICLE_INSURANCE]: 'Seguro del vehículo',
};

export const MOTOR_VEHICLES: VehicleType[] = [VehicleType.MOTO, VehicleType.AUTO, VehicleType.CAMIONETA, VehicleType.CAMION];

// Documentos que vencen: se pide la fecha y, vencidos, bloquean pedidos.
export const EXPIRING_DOCUMENTS: DeliveryDocumentType[] = [
  DeliveryDocumentType.DRIVER_LICENSE,
  DeliveryDocumentType.VEHICLE_INSURANCE,
];

export function requiredDocuments(vehicleType: VehicleType | null | undefined): DeliveryDocumentType[] {
  const base = [DeliveryDocumentType.DNI_FRONT, DeliveryDocumentType.DNI_BACK, DeliveryDocumentType.SELFIE];
  return vehicleType && MOTOR_VEHICLES.includes(vehicleType) ? [...base, ...EXPIRING_DOCUMENTS] : base;
}

export const MIN_AGE = 18;

// Edad cumplida a la fecha `now` (birthDate en formato YYYY-MM-DD).
export function ageOn(birthDate: string, now: Date): number {
  const [y, m, d] = birthDate.split('-').map(Number);
  let age = now.getUTCFullYear() - y;
  const beforeBirthday = now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d);
  if (beforeBirthday) age--;
  return age;
}

// Dígito verificador de CUIL/CUIT (módulo 11).
export function isValidCuil(cuil: string): boolean {
  if (!/^\d{11}$/.test(cuil)) return false;
  if (!['20', '23', '24', '27'].includes(cuil.slice(0, 2))) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(cuil[i]), 0);
  const mod = 11 - (sum % 11);
  const check = mod === 11 ? 0 : mod === 10 ? 9 : mod;
  return check === Number(cuil[10]);
}

// Hoy en Argentina (UTC-3) como YYYY-MM-DD, para comparar con vencimientos.
export function todayAr(now: Date): string {
  return new Date(now.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

// Tipo real del archivo por su contenido (firma), no por el nombre.
export function detectFileType(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;
