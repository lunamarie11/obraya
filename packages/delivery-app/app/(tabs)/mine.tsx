import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import type { Order } from '@obraya/shared';
import { api, formatARS } from '@/lib/api';
import { colors, spacing } from '@/theme';
import { Card, Pill, Title, styles as ui } from '@/components/ui';
import { STAGE_LABELS, TripActions } from '@/components/TripActions';

export default function MineScreen() {
  const mine = useQuery({
    queryKey: ['mine'],
    queryFn: () => api.get('/delivery-orders/mine').then((r) => r.data as Array<Order & Record<string, any>>),
    refetchInterval: 15_000,
  });
  const orders = mine.data ?? [];
  const active = orders.filter((o) => o.status === 'Despachado' && o.deliveryStage !== 'returned');
  const done = orders.filter((o) => !active.includes(o)).slice(0, 20);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={mine.isRefetching} onRefresh={() => mine.refetch()} />}>
        <Title>Mis pedidos</Title>
        {active.length === 0 && (
          <Card>
            <Text style={ui.muted}>No tenés pedidos en curso. Aceptá una oferta o tomá un pedido disponible.</Text>
          </Card>
        )}
        {active.map((o) => (
          <Card key={o.id}>
            <View style={styles.row}>
              <Text style={styles.orderTitle}>#{o.orderNumber}</Text>
              <Pill text={STAGE_LABELS[o.deliveryStage ?? 'assigned']} color={colors.primaryDark} bg="#fff7ed" />
            </View>
            {o.deliveryAddress && (
              <Text style={ui.body}>
                {o.deliveryAddress.street}, {o.deliveryAddress.city}
                {o.deliveryAddress.notes ? ` · ${o.deliveryAddress.notes}` : ''}
              </Text>
            )}
            <View style={[styles.row, { gap: spacing.sm, marginVertical: spacing.sm, flexWrap: 'wrap', justifyContent: 'flex-start' }]}>
              {o.deliveryPay && <Pill text={`Ganás ${formatARS(o.deliveryPay.earning)}`} color="#047857" bg="#ecfdf5" />}
              {o.deliveryPay && o.deliveryPay.cashToCollect > 0 && (
                <Pill text={`Cobrás ${formatARS(o.deliveryPay.cashToCollect)} en efectivo`} color={colors.amber600} bg="#fffbeb" />
              )}
            </View>
            <TripActions order={o} />
          </Card>
        ))}

        {done.length > 0 && <Text style={styles.section}>Anteriores</Text>}
        {done.map((o) => (
          <Card key={o.id}>
            <View style={styles.row}>
              <Text style={styles.orderTitle}>#{o.orderNumber}</Text>
              <Text style={ui.muted}>{o.status === 'Despachado' ? STAGE_LABELS[o.deliveryStage ?? 'assigned'] : o.status}</Text>
            </View>
            {o.deliveryPay && o.status === 'Entregado' && <Text style={ui.muted}>Ganaste {formatARS(o.deliveryPay.earning)}</Text>}
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate50 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  orderTitle: { fontSize: 15, fontWeight: '800', color: colors.slate900 },
  section: { fontSize: 15, fontWeight: '800', color: colors.slate700, marginVertical: spacing.sm },
});
