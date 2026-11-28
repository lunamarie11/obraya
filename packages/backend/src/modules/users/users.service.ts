import {
  Injectable,
  Logger,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import {
  Company,
  CompanyStatus,
  CompanyIvaCondition,
  FleetType,
  PickupConfig,
  ShippingConfig,
  normalizePostalCode,
} from './entities/company.entity';
import { UpdateShippingConfigDto } from './dto/update-shipping-config.dto';
import { GooglePlacesService } from '../geo/google-places.service';
import type { GeoArea } from '../geo/geo.types';
import { CompanyUser, UserRole } from './entities/company-user.entity';
import { RegisterCompanyDto } from './dto/register-company.dto';
import { InviteUserDto } from './dto/invite-user.dto';
import { AfipService } from '../afip/afip.service';
import { EmailService } from '../email/email.service';
import { ConfigService } from '@nestjs/config';
import { normalizeEmail } from '../../common/utils/normalize-email';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(Company)
    private readonly companyRepo: Repository<Company>,
    @InjectRepository(CompanyUser)
    private readonly companyUserRepo: Repository<CompanyUser>,
    private readonly afipService: AfipService,
    private readonly emailService: EmailService,
    private readonly config: ConfigService,
    private readonly places: GooglePlacesService,
  ) {}

  async registerCompany(dto: RegisterCompanyDto): Promise<{ company: Company; adminUser: CompanyUser }> {
    // Normalizamos los emails (trim + lowercase) ANTES de chequear unicidad
    // y guardar: ver normalize-email.ts, es la causa raíz del bug de login
    // "me registré y después no puedo entrar" cuando el email se tipea con
    // distinta capitalización entre el registro y el login.
    const email = normalizeEmail(dto.email);
    const adminEmail = normalizeEmail(dto.adminEmail);

    // Verificar CUIT único
    const existingCompany = await this.companyRepo.findOne({ where: { cuit: dto.cuit } });
    if (existingCompany) {
      throw new ConflictException(`Ya existe una empresa registrada con el CUIT ${dto.cuit}`);
    }

    // Verificar email de empresa único
    const existingEmail = await this.companyRepo.findOne({ where: { email } });
    if (existingEmail) {
      throw new ConflictException('El email de empresa ya está registrado');
    }

    // Verificar email de admin único
    const existingAdminEmail = await this.companyUserRepo.findOne({ where: { email: adminEmail } });
    if (existingAdminEmail) {
      throw new ConflictException('El email del administrador ya está en uso');
    }

    // Crear empresa
    const company = this.companyRepo.create({
      cuit: dto.cuit,
      razonSocial: dto.razonSocial,
      email,
      phone: dto.phone,
      city: dto.city,
      province: dto.province,
      status: CompanyStatus.PENDING,
      ivaCondition: dto.ivaCondition ?? CompanyIvaCondition.RESPONSABLE_INSCRIPTO,
    });
    await this.companyRepo.save(company);

    // Validación de CUIT contra el padrón de AFIP (ver ADR-010). Best-effort:
    // no bloquea el registro si AFIP no está configurado o el padrón no
    // responde (en homologación no es confiable para CUITs de terceros).
    this.afipService
      .getTaxpayerDetails(dto.cuit)
      .then((info) => {
        if (info) this.logger.log(`Padrón AFIP encontró datos para CUIT ${dto.cuit} al registrar ${company.razonSocial}`);
      })
      .catch((err) => this.logger.warn(`No se pudo validar el CUIT ${dto.cuit} contra AFIP: ${(err as Error).message}`));

    // Crear usuario administrador
    const passwordHash = await bcrypt.hash(dto.adminPassword, 12);
    const adminUser = this.companyUserRepo.create({
      companyId: company.id,
      email: adminEmail,
      passwordHash,
      firstName: dto.adminFirstName,
      lastName: dto.adminLastName,
      role: UserRole.ADMIN,
      isActive: true,
    });
    await this.companyUserRepo.save(adminUser);

    // Email de confirmacion al que se registra + alerta interna a ObraYa
    // para que sepan que hay una empresa pendiente de aprobar (ver
    // ADR-025). Best-effort: no bloquea el registro si SES falla.
    this.emailService
      .sendRegistrationReceivedEmail(dto.adminEmail, company.razonSocial)
      .catch((err) => this.logger.warn(`No se pudo enviar el email de registro a ${dto.adminEmail}: ${(err as Error).message}`));

    const adminNotificationEmail = this.config.get<string>('ADMIN_NOTIFICATION_EMAIL');
    if (adminNotificationEmail) {
      this.emailService
        .sendNewCompanyAdminAlert(adminNotificationEmail, company.razonSocial, company.cuit)
        .catch((err) => this.logger.warn(`No se pudo enviar la alerta de nueva empresa: ${(err as Error).message}`));
    }

    return { company, adminUser };
  }

  async findUserByEmail(email: string): Promise<CompanyUser | null> {
    return this.companyUserRepo.findOne({
      where: { email: normalizeEmail(email) },
      relations: ['company'],
    });
  }

  async findUserById(id: string): Promise<CompanyUser | null> {
    return this.companyUserRepo.findOne({
      where: { id },
      relations: ['company'],
    });
  }

  async findCompanyById(id: string): Promise<Company | null> {
    return this.companyRepo.findOne({ where: { id } });
  }

  // Perfil y datos bancarios (solo Admin, ver ADR-016). No incluye
  // deliveryZones: eso se gestiona por updateDeliveryZones con permisos
  // distintos (Admin o Logistica).
  async updateCompanyProfile(id: string, dto: Partial<Pick<Company, 'phone' | 'address' | 'city' | 'province' | 'bankingData'>>): Promise<Company> {
    await this.companyRepo.update(id, dto);
    return this.companyRepo.findOne({ where: { id } }) as Promise<Company>;
  }

  // Zonas de entrega: separado de updateCompanyProfile para que Logistica
  // pueda configurar entregas sin acceso a datos bancarios (ver ADR-016).
  async updateDeliveryZones(id: string, deliveryZones: Company['deliveryZones']): Promise<Company> {
    // Ver ADR-028: limpia códigos postales, una opción por tipo y datos de
    // retiro solo en la opción de retiro.
    const clean = deliveryZones.map((zone) => {
      const seen = new Set<string>();
      const options = zone.options.filter((o) => (seen.has(o.type) ? false : (seen.add(o.type), true)));
      return {
        id: zone.id,
        name: zone.name.trim(),
        zipCodes: [...new Set(zone.zipCodes.map((z) => normalizePostalCode(z)).filter(Boolean))],
        options: options.map((o) => ({
          type: o.type,
          shippingCost: o.type === FleetType.RETIRO_LOCAL ? 0 : o.shippingCost,
          promisedHours: o.promisedHours,
          ...(o.type === FleetType.RETIRO_LOCAL
            ? { pickupAddress: o.pickupAddress?.trim() ?? null, pickupHours: o.pickupHours?.trim() || null }
            : {}),
        })),
      };
    });
    await this.companyRepo.update(id, { deliveryZones: clean });
    return this.companyRepo.findOne({ where: { id } }) as Promise<Company>;
  }

  // Ver ADR-028 (rev. 19/11): la dirección del local y los barrios se
  // resuelven con Google en el servidor (nunca se guardan coordenadas o
  // nombres que mande el cliente).
  async updateShippingConfig(id: string, dto: UpdateShippingConfigDto): Promise<Company> {
    const company = await this.companyRepo.findOne({ where: { id } });
    if (!company) throw new NotFoundException('Empresa no encontrada');
    const previous = company.shippingConfig;

    let origin = previous?.origin ?? null;
    if (dto.originPlaceId && dto.originPlaceId !== origin?.placeId) {
      const place = await this.places.getPlace(dto.originPlaceId);
      origin = { placeId: place.placeId, address: place.formattedAddress, lat: place.lat, lng: place.lng };
    }
    if (dto.rings.length && !origin) {
      throw new BadRequestException('Para cobrar envío por distancia primero elegí la dirección del local');
    }

    const kms = dto.rings.map((r) => r.maxKm);
    if (new Set(kms).size !== kms.length) {
      throw new BadRequestException('Hay dos distancias iguales');
    }
    const rings = [...dto.rings]
      .sort((a, b) => a.maxKm - b.maxKm)
      .map((r) => {
        const seen = new Set<string>();
        return {
          id: r.id,
          maxKm: r.maxKm,
          options: r.options
            .filter((o) => (seen.has(o.type) ? false : (seen.add(o.type), true)))
            .map((o) => ({ type: o.type, shippingCost: o.shippingCost, promisedHours: o.promisedHours })),
        };
      });

    let pickup: PickupConfig | null = null;
    if (dto.pickup) {
      const known = new Map((previous?.pickup?.areas ?? []).map((a) => [a.placeId, a]));
      const areas: GeoArea[] = [];
      for (const placeId of [...new Set(dto.pickup.areaPlaceIds)]) {
        areas.push(known.get(placeId) ?? (await this.places.getArea(placeId)));
      }
      pickup = {
        enabled: dto.pickup.enabled,
        address: dto.pickup.address?.trim() ?? '',
        hours: dto.pickup.hours?.trim() || null,
        promisedHours: dto.pickup.promisedHours,
        areas,
      };
    }

    const shippingConfig: ShippingConfig = { origin, rings, pickup };
    await this.companyRepo.update(id, { shippingConfig });
    return this.companyRepo.findOne({ where: { id } }) as Promise<Company>;
  }

  async getCompanyUsers(companyId: string): Promise<CompanyUser[]> {
    return this.companyUserRepo.find({
      where: { companyId },
      select: ['id', 'email', 'firstName', 'lastName', 'role', 'isActive', 'lastLoginAt', 'createdAt'],
    });
  }

  async inviteUser(companyId: string, dto: InviteUserDto): Promise<CompanyUser> {
    const company = await this.companyRepo.findOne({ where: { id: companyId } });
    if (!company) throw new NotFoundException('Empresa no encontrada');

    const email = normalizeEmail(dto.email);
    const existing = await this.companyUserRepo.findOne({ where: { email } });
    if (existing) throw new ConflictException('El email ya está en uso');

    const inviteToken = uuidv4();
    const inviteExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 días

    const user = this.companyUserRepo.create({
      companyId,
      email,
      firstName: dto.firstName,
      lastName: dto.lastName,
      role: dto.role,
      passwordHash: '', // Se completa cuando acepta la invitación
      isActive: false,
      inviteToken,
      inviteExpiresAt,
    });
    const saved = await this.companyUserRepo.save(user);

    // Email de invitacion (ver ADR-011). Best-effort: no bloquea la creacion
    // de la invitacion si SES no esta configurado o falla.
    const frontendUrl = this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3002';
    const inviteLink = `${frontendUrl}/accept-invite?token=${inviteToken}`;
    this.emailService
      .sendInviteEmail(email, company.razonSocial, inviteLink)
      .catch((err) => this.logger.warn(`No se pudo enviar el email de invitacion a ${email}: ${(err as Error).message}`));

    return saved;
  }

  async acceptInvite(token: string, password: string): Promise<CompanyUser> {
    const user = await this.companyUserRepo.findOne({ where: { inviteToken: token } });
    if (!user) throw new BadRequestException('Token de invitación inválido');
    if (user.inviteExpiresAt < new Date()) throw new BadRequestException('El token de invitación expiró');

    user.passwordHash = await bcrypt.hash(password, 12);
    user.isActive = true;
    user.inviteToken = null as unknown as string;
    user.inviteExpiresAt = null as unknown as Date;
    return this.companyUserRepo.save(user);
  }

  async updateLastLogin(userId: string): Promise<void> {
    await this.companyUserRepo.update(userId, { lastLoginAt: new Date() });
  }
}
