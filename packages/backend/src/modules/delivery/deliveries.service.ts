import { Injectable, BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { Delivery } from './entities/delivery.entity';
import { GooglePlacesService } from '../geo/google-places.service';
import type { GeoArea } from '../geo/geo.types';
import { RegisterDeliveryDto } from './dto/register-delivery.dto';
import { UpdatePayoutInfoDto } from './dto/update-payout-info.dto';
import { normalizeEmail } from '../../common/utils/normalize-email';

@Injectable()
export class DeliveriesService {
  constructor(
    @InjectRepository(Delivery)
    private readonly deliveryRepo: Repository<Delivery>,
    private readonly places: GooglePlacesService,
  ) {}

  async register(dto: RegisterDeliveryDto): Promise<Delivery> {
    const email = normalizeEmail(dto.email);
    const existing = await this.deliveryRepo.findOne({ where: { email } });
    if (existing) {
      throw new ConflictException('El email ya está registrado');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const delivery = this.deliveryRepo.create({
      email,
      passwordHash,
      firstName: dto.firstName,
      lastName: dto.lastName,
      phone: dto.phone,
      vehicleType: dto.vehicleType,
      licensePlate: dto.licensePlate,
      isActive: true,
    });
    return this.deliveryRepo.save(delivery);
  }

  async validateDelivery(email: string, password: string): Promise<Delivery> {
    const delivery = await this.deliveryRepo.findOne({ where: { email: normalizeEmail(email) } });
    if (!delivery) throw new UnauthorizedException('Credenciales inválidas');
    if (!delivery.isActive) throw new UnauthorizedException('Cuenta inactiva');

    const passwordMatch = await bcrypt.compare(password, delivery.passwordHash);
    if (!passwordMatch) throw new UnauthorizedException('Credenciales inválidas');

    return delivery;
  }

  async findByEmail(email: string): Promise<Delivery | null> {
    return this.deliveryRepo.findOne({ where: { email: normalizeEmail(email) } });
  }

  async findById(id: string): Promise<Delivery | null> {
    return this.deliveryRepo.findOne({ where: { id } });
  }

  // Ver ADR-028.
  async findActiveAvailable(): Promise<Delivery[]> {
    return this.deliveryRepo.find({
      where: { isActive: true, isAvailable: true },
      select: ['id', 'vehicleType', 'zipCodes', 'areas'],
    });
  }

  // ADR-031: botón "Conectado". Solo se avisa a los conectados.
  async setAvailability(deliveryId: string, available: boolean): Promise<{ isAvailable: boolean }> {
    await this.deliveryRepo.update(deliveryId, { isAvailable: available });
    return { isAvailable: available };
  }

  // ADR-028 (rev. 19/11): los barrios se resuelven con Google en el servidor.
  async updateAreas(deliveryId: string, placeIds: string[]): Promise<GeoArea[]> {
    const current = await this.deliveryRepo.findOne({ where: { id: deliveryId }, select: ['id', 'areas'] });
    const known = new Map((current?.areas ?? []).map((a) => [a.placeId, a]));
    const areas: GeoArea[] = [];
    for (const placeId of [...new Set(placeIds)]) {
      areas.push(known.get(placeId) ?? (await this.places.getArea(placeId)));
    }
    await this.deliveryRepo.update(deliveryId, { areas });
    return areas;
  }

  // ADR-029: datos de cobro (CUIL + titular + CBU/CVU o alias).
  async updatePayoutInfo(deliveryId: string, dto: UpdatePayoutInfoDto) {
    const cbu = dto.cbu?.trim() || null;
    const alias = dto.alias?.trim().toLowerCase() || null;
    if (!cbu && !alias) throw new BadRequestException('Cargá el CBU/CVU o el alias de tu cuenta');
    await this.deliveryRepo.update(deliveryId, {
      cuil: dto.cuil,
      payoutHolderName: dto.holderName.trim(),
      payoutCbu: cbu,
      payoutAlias: alias,
    });
    return { cuil: dto.cuil, holderName: dto.holderName.trim(), cbu, alias };
  }

  async updateLastLogin(deliveryId: string): Promise<void> {
    await this.deliveryRepo.update(deliveryId, { lastLoginAt: new Date() });
  }
}
