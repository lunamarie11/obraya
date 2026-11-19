import { Injectable, ConflictException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { Delivery } from './entities/delivery.entity';
import { RegisterDeliveryDto } from './dto/register-delivery.dto';
import { normalizeEmail } from '../../common/utils/normalize-email';

@Injectable()
export class DeliveriesService {
  constructor(
    @InjectRepository(Delivery)
    private readonly deliveryRepo: Repository<Delivery>,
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
      select: ['id', 'vehicleType', 'zipCodes'],
    });
  }

  async updateZipCodes(deliveryId: string, zipCodes: string[]): Promise<string[]> {
    const clean = [...new Set(zipCodes.map((z) => z.trim().toUpperCase()).filter(Boolean))];
    await this.deliveryRepo.update(deliveryId, { zipCodes: clean });
    return clean;
  }

  async updateLastLogin(deliveryId: string): Promise<void> {
    await this.deliveryRepo.update(deliveryId, { lastLoginAt: new Date() });
  }
}
