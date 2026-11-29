import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, Vibration } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Order } from '@obraya/shared';
import { api, apiError, formatARS } from '@/lib/api';
import { colors, spacing } from '@/theme';
import { Button, ErrorText, styles as ui } from './ui';

// ADR-033: oferta exclusiva con cuenta regresiva. Mientras está conectado,
// la app consulta cada 5 s; además llega por push (ADR-034).
interface ActiveOffer {
  id: string;
  expiresAt: string;
  secondsLeft: number;
  distanceMeters: number | null;
  order: Order & { totalWeightKg?: number; weightIncomplete?: boolean };
}

export function OfferCard({ enabled }: { enabled: boolean }) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['offer'],
    queryFn: () => api.get('/delivery-orders/offers/active').then((r) => (r.data?.id ? (r.data as ActiveOffer) : null)),
    enabled,
    refetchInterval: 5000,
  });
  const offer = query.data ?? null;

  const seen = useRef<string | null>(null);
  const total = useRef(60);
  useEffect(() => {
    if (offer && seen.current !== offer.id) {
      seen.current = offer.id;
      total.current = Math.max(1, offer.secondsLeft);
      Vibration.vibrate([0, 300, 150, 300]);
    }
  }, [offer]);

  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!offer) return;
    const tick = () => setLeft(Math.max(0, Math.round((new Date(offer.expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [offer]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['offer'] });
    qc.invalidateQueries({ queryKey: ['available'] });
    qc.invalidateQueries({ queryKey: ['mine'] });
  };
  const respond = useMutation({
    mutationFn: (action: 'accept' | 'reject') => api.post(`/delivery-orders/offers/${offer!.id}/${action}`),
    onSuccess: refresh,
    onError: refresh,
  });

  if (!offer || left <= 0) return null;
  const o = offer.order;
  const pct = Math.min(100, (left / total.current) * 100);
  const items = o.items?.reduce((s, it) => s + it.quantity, 0) ?? 0;

  return (
    <View style={styles.card} accessibilityRole="alert">
      <View style={styles.row}>
        <Text style={styles.title}>Te ofrecemos un pedido</Text>
        <Text style={styles.seconds}>{left} s</Text>
      </View>
      <View style={styles.bar}>
        <View style={[styles.barFill, { width: `${pct}%` }]} />
      </View>
      {o.deliveryPay && <Text style={styles.earning}>Ganás {formatARS(o.deliveryPay.earning)}</Text>}
      {o.deliveryPay && o.deliveryPay.cashToCollect > 0 && (
        <Text style={styles.cash}>Cobrás {formatARS(o.deliveryPay.cashToCollect)} en efectivo</Text>
      )}
      {offer.distanceMeters != null && (
        <Text style={ui.body}>
          El local está a {offer.distanceMeters < 1000 ? `${offer.distanceMeters} m` : `${(offer.distanceMeters / 1000).toFixed(1)} km`}
        </Text>
      )}
      {o.deliveryAddress && (
        <Text style={ui.body}>
          Entrega en {o.deliveryAddress.street}, {o.deliveryAddress.city}
        </Text>
      )}
      <Text style={ui.muted}>
        {o.weightIncomplete ? 'Pedido grande' : `${Number(o.totalWeightKg ?? 0)} kg`} · {items} ítems
      </Text>
      {respond.isError && <ErrorText>{apiError(respond.error, 'La oferta ya no está disponible.')}</ErrorText>}
      <View style={[styles.row, { marginTop: spacing.md, gap: spacing.sm }]}>
        <Button title="Rechazar" tone="neutral" onPress={() => respond.mutate('reject')} disabled={respond.isPending} style={{ flex: 1 }} />
        <Button title="Aceptar pedido" onPress={() => respond.mutate('accept')} loading={respond.isPending} style={{ flex: 2 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.primary,
    padding: spacing.lg,
    marginBottom: spacing.md,
    gap: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 17, fontWeight: '800', color: colors.slate900 },
  seconds: { fontSize: 16, fontWeight: '800', color: colors.primaryDark },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#ffedd5', overflow: 'hidden', marginVertical: 6 },
  barFill: { height: 6, backgroundColor: colors.primary },
  earning: { fontSize: 18, fontWeight: '800', color: '#047857' },
  cash: { fontSize: 14, fontWeight: '700', color: colors.amber600 },
});
