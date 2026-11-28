import { GooglePlacesService } from '../../geo/google-places.service';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UsersService } from '../users.service';
import { Company, FleetType } from '../entities/company.entity';
import { CompanyUser } from '../entities/company-user.entity';
import { AfipService } from '../../afip/afip.service';
import { EmailService } from '../../email/email.service';
import { ConfigService } from '@nestjs/config';

function makeCompany(overrides: Partial<Company> = {}): Company {
  const c = new Company();
  c.id = 'company-uuid-1';
  c.razonSocial = 'Cerámicas del Sur S.A.';
  c.cuit = '30500010912';
  return Object.assign(c, overrides);
}

const mockCompanyRepo = {
  update: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn((v) => v),
  save: jest.fn((v) => Promise.resolve(v)),
};

const mockCompanyUserRepo = {
  findOne: jest.fn(),
  create: jest.fn((v) => v),
  save: jest.fn((v) => Promise.resolve(v)),
};

const mockAfipService = {
  getTaxpayerDetails: jest.fn().mockResolvedValue(null),
};
const mockEmailService = {
  sendRegistrationReceivedEmail: jest.fn().mockResolvedValue(undefined),
  sendNewCompanyAdminAlert: jest.fn().mockResolvedValue(undefined),
};
const mockConfig = { get: jest.fn() };

// ADR-028 (rev. 19/11): Google deshabilitado por default; cada test lo habilita.
const mockPlacesService = {
  isEnabled: jest.fn().mockReturnValue(false),
  getPlace: jest.fn(),
  getArea: jest.fn(),
  geocodeText: jest.fn().mockResolvedValue(null),
};

describe('UsersService', () => {
  let service: UsersService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        { provide: GooglePlacesService, useValue: mockPlacesService },
        UsersService,
        { provide: getRepositoryToken(Company), useValue: mockCompanyRepo },
        { provide: getRepositoryToken(CompanyUser), useValue: mockCompanyUserRepo },
        { provide: AfipService, useValue: mockAfipService },
        { provide: EmailService, useValue: mockEmailService },
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();

    service = module.get(UsersService);
  });

  describe('updateCompanyProfile', () => {
    it('actualiza solo los campos de perfil/bancarios, sin tocar deliveryZones', async () => {
      const updated = makeCompany({ phone: '+54 11 1234-5678' });
      mockCompanyRepo.findOne.mockResolvedValue(updated);

      const dto = { phone: '+54 11 1234-5678', bankingData: { cbu: '123' } };
      const result = await service.updateCompanyProfile('company-uuid-1', dto as any);

      expect(mockCompanyRepo.update).toHaveBeenCalledWith('company-uuid-1', dto);
      expect(result).toBe(updated);
    });
  });

  describe('updateDeliveryZones', () => {
    it('actualiza unicamente deliveryZones', async () => {
      const zones = [
        { id: 'z1', name: 'CABA', zipCodes: ['1425'], options: [{ type: FleetType.PROPIA, shippingCost: 500, promisedHours: 24 }] },
      ];
      const updated = makeCompany({ deliveryZones: zones });
      mockCompanyRepo.findOne.mockResolvedValue(updated);

      const result = await service.updateDeliveryZones('company-uuid-1', zones);

      expect(mockCompanyRepo.update).toHaveBeenCalledWith('company-uuid-1', { deliveryZones: zones });
      expect(result.deliveryZones).toEqual(zones);
    });

    it('ADR-028: limpia códigos postales, deja una opción por tipo y datos de retiro solo en el retiro', async () => {
      mockCompanyRepo.findOne.mockResolvedValue(makeCompany({}));
      await service.updateDeliveryZones('company-uuid-1', [
        {
          id: 'z1',
          name: ' Almagro ',
          zipCodes: [' 1173 ', '1173', 'c1181abc', ''],
          options: [
            { type: FleetType.TERCERIZADA, shippingCost: 800, promisedHours: 24, pickupAddress: 'no va' },
            { type: FleetType.TERCERIZADA, shippingCost: 1, promisedHours: 1 },
            { type: FleetType.RETIRO_LOCAL, shippingCost: 999, promisedHours: 2, pickupAddress: ' Av. Corrientes 1234 ', pickupHours: '' },
          ],
        },
      ] as any);
      expect(mockCompanyRepo.update).toHaveBeenCalledWith('company-uuid-1', {
        deliveryZones: [
          {
            id: 'z1',
            name: 'Almagro',
            zipCodes: ['1173', 'C1181ABC'],
            options: [
              { type: FleetType.TERCERIZADA, shippingCost: 800, promisedHours: 24 },
              { type: FleetType.RETIRO_LOCAL, shippingCost: 0, promisedHours: 2, pickupAddress: 'Av. Corrientes 1234', pickupHours: null },
            ],
          },
        ],
      });
    });
  });

  describe('updateShippingConfig (ADR-028 rev. 19/11)', () => {
    beforeEach(() => {
      mockPlacesService.getPlace.mockResolvedValue({
        placeId: 'ChIJ_local_000', formattedAddress: 'Av. Corrientes 1234, CABA', lat: -34.6, lng: -58.38,
      });
      mockPlacesService.getArea.mockResolvedValue({ placeId: 'ChIJ_almagro_0', name: 'Almagro', province: 'CABA' });
    });

    it('resuelve local y barrios con Google, ordena las distancias y no confía en lo que manda el cliente', async () => {
      mockCompanyRepo.findOne.mockResolvedValue(makeCompany({}));
      await service.updateShippingConfig('company-uuid-1', {
        originPlaceId: 'ChIJ_local_000',
        rings: [
          { id: 'b', maxKm: 15, options: [{ type: FleetType.TERCERIZADA, shippingCost: 1500, promisedHours: 48 }] },
          { id: 'a', maxKm: 5, options: [
            { type: FleetType.PROPIA, shippingCost: 500, promisedHours: 24 },
            { type: FleetType.PROPIA, shippingCost: 1, promisedHours: 1 },
          ] },
        ],
        pickup: { enabled: true, address: ' Av. Corrientes 1234 ', hours: '', promisedHours: 2, areaPlaceIds: ['ChIJ_almagro_0', 'ChIJ_almagro_0'] },
      } as any);
      expect(mockCompanyRepo.update).toHaveBeenCalledWith('company-uuid-1', {
        shippingConfig: {
          origin: { placeId: 'ChIJ_local_000', address: 'Av. Corrientes 1234, CABA', lat: -34.6, lng: -58.38 },
          rings: [
            { id: 'a', maxKm: 5, options: [{ type: FleetType.PROPIA, shippingCost: 500, promisedHours: 24 }] },
            { id: 'b', maxKm: 15, options: [{ type: FleetType.TERCERIZADA, shippingCost: 1500, promisedHours: 48 }] },
          ],
          pickup: {
            enabled: true, address: 'Av. Corrientes 1234', hours: null, promisedHours: 2,
            areas: [{ placeId: 'ChIJ_almagro_0', name: 'Almagro', province: 'CABA' }],
          },
        },
      });
      expect(mockPlacesService.getArea).toHaveBeenCalledTimes(1);
    });

    it('distancias sin dirección del local → BadRequest', async () => {
      mockCompanyRepo.findOne.mockResolvedValue(makeCompany({ shippingConfig: null } as any));
      await expect(service.updateShippingConfig('company-uuid-1', {
        rings: [{ id: 'a', maxKm: 5, options: [{ type: FleetType.PROPIA, shippingCost: 500, promisedHours: 24 }] }],
      } as any)).rejects.toThrow('dirección del local');
    });

    it('dos distancias iguales → BadRequest', async () => {
      mockCompanyRepo.findOne.mockResolvedValue(makeCompany({}));
      const opt = [{ type: FleetType.PROPIA, shippingCost: 500, promisedHours: 24 }];
      await expect(service.updateShippingConfig('company-uuid-1', {
        originPlaceId: 'ChIJ_local_000',
        rings: [{ id: 'a', maxKm: 5, options: opt }, { id: 'b', maxKm: 5, options: opt }],
      } as any)).rejects.toThrow('dos distancias iguales');
    });

    it('no vuelve a consultar a Google el local ya guardado', async () => {
      mockCompanyRepo.findOne.mockResolvedValue(makeCompany({
        shippingConfig: { origin: { placeId: 'ChIJ_local_000', address: 'X', lat: 1, lng: 2 }, rings: [], pickup: null },
      } as any));
      await service.updateShippingConfig('company-uuid-1', { originPlaceId: 'ChIJ_local_000', rings: [] } as any);
      expect(mockPlacesService.getPlace).not.toHaveBeenCalled();
    });
  });

  // Bug real en producción: un cliente se registró, el email quedó guardado
  // con mayúsculas/espacios, y al loguearse con la versión normalizada no se
  // encontraba la fila -> "Credenciales inválidas". Ver normalize-email.ts.
  describe('normalización de email', () => {
    it('findUserByEmail busca usando el email normalizado (trim + lowercase)', async () => {
      const user = new CompanyUser();
      mockCompanyUserRepo.findOne.mockResolvedValue(user);

      await service.findUserByEmail('  Admin@Empresa.COM  ');

      expect(mockCompanyUserRepo.findOne).toHaveBeenCalledWith({
        where: { email: 'admin@empresa.com' },
        relations: ['company'],
      });
    });

    it('registerCompany guarda la empresa y el admin con el email normalizado', async () => {
      mockCompanyRepo.findOne.mockResolvedValue(null);
      mockCompanyUserRepo.findOne.mockResolvedValue(null);

      const dto = {
        cuit: '30500010912',
        razonSocial: 'Cerámicas del Sur S.A.',
        email: '  Empresa@Test.COM  ',
        phone: '+54 11 1234-5678',
        city: 'CABA',
        province: 'Buenos Aires',
        adminEmail: '  Admin@Empresa.COM  ',
        adminPassword: 'Password123!',
        adminFirstName: 'Juan',
        adminLastName: 'Perez',
      } as any;

      const { company, adminUser } = await service.registerCompany(dto);

      expect(company.email).toBe('empresa@test.com');
      expect(adminUser.email).toBe('admin@empresa.com');
    });
  });
});
