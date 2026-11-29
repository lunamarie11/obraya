import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Or, Repository } from 'typeorm';
import * as webpush from 'web-push';
import { Delivery } from './entities/delivery.entity';
import { DeliveryPushSubscription } from './entities/delivery-push-subscription.entity';
import { EmailService } from '../email/email.service';

export interface NewOrderAlert {
  orderId: string;
  area: string; // barrio o zona, nunca la dirección exacta
  earning: number; // centavos
  weightLabel: string; // "100 kg" o "grande"
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

const EMAIL_COOLDOWN_MS = 15 * 60 * 1000;

// Ver ADR-031: avisos de pedidos nuevos a repartidores independientes.
// Web Push estándar (VAPID) y, si el repartidor no tiene ninguna suscripción,
// un mail cada 15 minutos como máximo. Best-effort: nunca tira errores hacia
// afuera (el cambio de estado del pedido no depende de esto).
@Injectable()
export class DeliveryAlertsService implements OnModuleInit {
  private readonly logger = new Logger(DeliveryAlertsService.name);
  private pushEnabled = false;
  private publicKey: string | null = null;

  constructor(
    @InjectRepository(DeliveryPushSubscription)
    private readonly subscriptionRepo: Repository<DeliveryPushSubscription>,
    @InjectRepository(Delivery)
    private readonly deliveryRepo: Repository<Delivery>,
    private readonly emailService: EmailService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    const publicKey = this.config.get<string>('VAPID_PUBLIC_KEY')?.trim();
    const privateKey = this.config.get<string>('VAPID_PRIVATE_KEY')?.trim();
    if (!publicKey || !privateKey) {
      this.logger.warn('Faltan VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY: avisos push a repartidores deshabilitados (queda el mail)');
      return;
    }
    try {
      const subject = this.config.get<string>('FRONTEND_URL') || 'https://app.obraya.com.ar';
      webpush.setVapidDetails(subject.startsWith('http') || subject.startsWith('mailto:') ? subject : `https://${subject}`, publicKey, privateKey);
      this.publicKey = publicKey;
      this.pushEnabled = true;
    } catch (err) {
      this.logger.error(`Claves VAPID inválidas: ${(err as Error).message}`);
    }
  }

  getPublicKey(): string | null {
    return this.publicKey;
  }

  async subscribe(deliveryId: string, input: PushSubscriptionInput, userAgent?: string): Promise<void> {
    let url: URL;
    try {
      url = new URL(input.endpoint);
    } catch {
      throw new BadRequestException('Suscripción inválida');
    }
    // Solo servicios de push reales por HTTPS: si no, el servidor le haría
    // requests a cualquier URL que mande el cliente (SSRF).
    if (url.protocol !== 'https:' || !isKnownPushService(url.hostname)) {
      throw new BadRequestException('Suscripción inválida');
    }

    const existing = await this.subscriptionRepo.findOne({ where: { endpoint: input.endpoint } });
    await this.subscriptionRepo.save(
      this.subscriptionRepo.create({
        ...(existing ? { id: existing.id } : {}),
        // Si el mismo navegador cambia de cuenta, la suscripción pasa a la nueva.
        deliveryId,
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent: userAgent?.slice(0, 300) ?? null,
      }),
    );
  }

  async unsubscribe(deliveryId: string, endpoint: string): Promise<void> {
    await this.subscriptionRepo.delete({ deliveryId, endpoint });
  }

  async hasSubscription(deliveryId: string): Promise<boolean> {
    return (await this.subscriptionRepo.count({ where: { deliveryId } })) > 0;
  }

  // ADR-033: cuáles de estos repartidores tienen push activo (para priorizar
  // ofertas a quien seguro se entera).
  async subscribedDeliveryIds(deliveryIds: string[]): Promise<Set<string>> {
    if (!deliveryIds.length) return new Set();
    const rows = await this.subscriptionRepo.find({ where: { deliveryId: In(deliveryIds) }, select: ['deliveryId'] });
    return new Set(rows.map((r) => r.deliveryId));
  }

  // ADR-033: oferta exclusiva con tiempo para aceptar. Solo push (un mail
  // llegaría tarde); la app abierta la ve por su cuenta.
  async notifyOffer(deliveryId: string, alert: NewOrderAlert & { seconds: number }): Promise<void> {
    if (!this.pushEnabled) return;
    try {
      const subscriptions = await this.subscriptionRepo.find({ where: { deliveryId } });
      const payload = JSON.stringify({
        title: `Te ofrecemos un pedido en ${alert.area}`,
        body: `Ganás ${formatArs(alert.earning)} · ${alert.weightLabel}. Tenés ${alert.seconds} s para aceptarlo.`,
        url: '/delivery/orders',
        tag: `offer-${alert.orderId}`,
      });
      await Promise.all(subscriptions.map((sub) => this.sendPush(sub, payload)));
    } catch (err) {
      this.logger.warn(`No se pudo avisar la oferta del pedido ${alert.orderId}: ${(err as Error).message}`);
    }
  }

  // Avisa a estos repartidores (ya filtrados como elegibles) de un pedido nuevo.
  async notifyNewOrder(deliveryIds: string[], alert: NewOrderAlert, now = new Date()): Promise<void> {
    if (!deliveryIds.length) return;
    try {
      const subscriptions = await this.subscriptionRepo.find({ where: { deliveryId: In(deliveryIds) } });
      const withPush = new Set<string>();

      if (this.pushEnabled && subscriptions.length) {
        const payload = JSON.stringify({
          title: `Nuevo pedido en ${alert.area}`,
          body: `Ganás ${formatArs(alert.earning)} · ${alert.weightLabel}. Tocá para verlo.`,
          url: '/delivery/orders',
          tag: `order-${alert.orderId}`,
        });
        await Promise.all(
          subscriptions.map(async (sub) => {
            const ok = await this.sendPush(sub, payload);
            if (ok) withPush.add(sub.deliveryId);
          }),
        );
      }

      // Mail de respaldo para quien no recibió ningún push, con cooldown.
      const needEmail = deliveryIds.filter((id) => !withPush.has(id));
      if (!needEmail.length) return;
      const cutoff = new Date(now.getTime() - EMAIL_COOLDOWN_MS);
      const deliveries = await this.deliveryRepo.find({
        where: { id: In(needEmail), lastOrderAlertEmailAt: Or(IsNull(), LessThan(cutoff)) },
        select: ['id', 'email', 'firstName'],
      });
      for (const d of deliveries) {
        await this.deliveryRepo.update(d.id, { lastOrderAlertEmailAt: now });
        this.emailService
          .sendDeliveryNewOrderEmail(d.email, d.firstName, {
            area: alert.area,
            earning: formatArs(alert.earning),
            weightLabel: alert.weightLabel,
          })
          .catch((err) => this.logger.warn(`No se pudo mandar el mail de pedido nuevo: ${(err as Error).message}`));
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar el pedido ${alert.orderId}: ${(err as Error).message}`);
    }
  }

  private async sendPush(sub: DeliveryPushSubscription, payload: string): Promise<boolean> {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { TTL: 15 * 60, urgency: 'high' },
      );
      await this.subscriptionRepo.update(sub.id, { lastSuccessAt: new Date() });
      return true;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        // El navegador dio de baja la suscripción: se borra.
        await this.subscriptionRepo.delete(sub.id);
      } else {
        this.logger.warn(`Push a repartidor ${sub.deliveryId} falló (${status ?? 'sin respuesta'})`);
      }
      return false;
    }
  }
}

// Servicios de push de Chrome/Android (FCM), Firefox, Safari/iOS y Edge.
const PUSH_SERVICE_SUFFIXES = ['.googleapis.com', '.mozilla.com', '.push.apple.com', '.notify.windows.com'];

export function isKnownPushService(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return PUSH_SERVICE_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

function formatArs(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString('es-AR')}`;
}
