import { GeoModule } from '../geo/geo.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Delivery } from './entities/delivery.entity';
import { DeliveryLedgerEntry } from './entities/delivery-ledger-entry.entity';
import { DeliveryDocument } from './entities/delivery-document.entity';
import { DeliveryPushSubscription } from './entities/delivery-push-subscription.entity';
import { DeliveryAlertsService } from './delivery-alerts.service';
import { DeliveryVerificationService } from './delivery-verification.service';
import { DeliveryVerificationAdminController } from './delivery-verification-admin.controller';
import { PrivateStorageService } from './private-storage.service';
import { EmailModule } from '../email/email.module';
import { DeliveryEarningsService } from './delivery-earnings.service';
import { DeliveryPayoutsAdminController } from './delivery-payouts-admin.controller';
import { DeliveriesService } from './deliveries.service';
import { DeliveryAuthService } from './delivery-auth.service';
import { DeliveryAuthController } from './delivery-auth.controller';
import { DeliveryProfileController } from './delivery-profile.controller';
import { DeliveryJwtStrategy } from './strategies/delivery-jwt.strategy';

@Module({
  imports: [
    TypeOrmModule.forFeature([Delivery, DeliveryLedgerEntry, DeliveryDocument, DeliveryPushSubscription]),
    GeoModule,
    EmailModule,
    PassportModule.register({ defaultStrategy: 'jwt-delivery' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get('jwt.secret'),
        signOptions: { expiresIn: config.get('jwt.expiration') },
      }),
    }),
  ],
  controllers: [
    DeliveryAuthController,
    DeliveryProfileController,
    DeliveryPayoutsAdminController,
    DeliveryVerificationAdminController,
  ],
  providers: [
    DeliveriesService,
    DeliveryAuthService,
    DeliveryJwtStrategy,
    DeliveryEarningsService,
    DeliveryVerificationService,
    PrivateStorageService,
    DeliveryAlertsService,
  ],
  exports: [
    DeliveriesService,
    DeliveryAuthService,
    DeliveryEarningsService,
    DeliveryVerificationService,
    DeliveryAlertsService,
    PrivateStorageService,
  ],
})
export class DeliveryModule {}
