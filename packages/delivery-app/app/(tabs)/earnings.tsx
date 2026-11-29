import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { useQuery } from '@tanstack/react-query';
import type { DeliveryEarningsSummary, DeliveryLedgerEntryType } from '@obraya/shared';
import { api, formatARS } from '@/lib/api';
import { WEB_URL } from '@/lib/config';
import { colors, spacing } from '@/theme';
import { Button, Card, Title, styles as ui } from '@/components/ui';

// ADR-029: saldo, semana y movimientos. Los datos de cobro se editan en la web.
const LABELS: Record<DeliveryLedgerEntryType, string> = {
  earning: 'Envío entregado',
  cash_collected: 'Efectivo cobrado',
  payout: 'Pago de ObraYa',
  cash_deposit: 'Depósito de efectivo',
  adjustment: 'Ajuste',
};

export default function EarningsScreen() {
  const q = useQuery({
    queryKey: ['earnings'],
    queryFn: () => api.get('/delivery-profile/earnings', { params: { limit: 30 } }).then((r) => r.data as DeliveryEarningsSummary),
  });
  const d = q.data;
  const owes = (d?.balance ?? 0) < 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        <Title>Ganancias</Title>
        {d && (
          <>
            <Card style={owes ? { backgroundColor: '#fffbeb' } : undefined}>
              <Text style={ui.muted}>{owes ? 'Efectivo a depositar a ObraYa' : 'Saldo a cobrar'}</Text>
              <Text style={[styles.balance, owes && { color: colors.amber600 }]}>{formatARS(Math.abs(d.balance))}</Text>
              <Text style={ui.muted}>
                {owes
                  ? 'Cobraste en efectivo más de lo que ganaste. Depositá la diferencia; se descuenta de tus próximas ganancias.'
                  : d.balance > 0
                    ? 'ObraYa te transfiere a la cuenta que cargaste.'
                    : 'Estás al día.'}
              </Text>
            </Card>
            <View style={styles.stats}>
              <Card style={styles.stat}>
                <Text style={ui.muted}>Esta semana</Text>
                <Text style={styles.statValue}>{formatARS(d.earnedThisWeek)}</Text>
              </Card>
              <Card style={styles.stat}>
                <Text style={ui.muted}>Entregas</Text>
                <Text style={styles.statValue}>{d.deliveredCount}</Text>
              </Card>
            </View>
            <Button
              title="Datos para cobrar (CBU / alias)"
              tone="neutral"
              onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/delivery/earnings`)}
              style={{ marginBottom: spacing.md }}
            />
            <Text style={styles.section}>Movimientos</Text>
            {d.entries.length === 0 && (
              <Card>
                <Text style={ui.muted}>Todavía no tenés movimientos.</Text>
              </Card>
            )}
            {d.entries.map((e) => (
              <Card key={e.id} style={styles.entry}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.entryTitle}>{LABELS[e.type]}</Text>
                  <Text style={ui.muted} numberOfLines={1}>
                    {e.description}
                  </Text>
                </View>
                <Text style={[styles.amount, { color: e.amount > 0 ? '#047857' : colors.slate700 }]}>
                  {e.amount > 0 ? '+' : '−'}
                  {formatARS(Math.abs(e.amount))}
                </Text>
              </Card>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate50 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  balance: { fontSize: 32, fontWeight: '900', color: colors.slate900, marginVertical: 4 },
  stats: { flexDirection: 'row', gap: spacing.md },
  stat: { flex: 1 },
  statValue: { fontSize: 17, fontWeight: '800', color: colors.slate900, marginTop: 4 },
  section: { fontSize: 15, fontWeight: '800', color: colors.slate700, marginVertical: spacing.sm },
  entry: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  entryTitle: { fontSize: 14, fontWeight: '700', color: colors.slate800 },
  amount: { fontSize: 14, fontWeight: '800' },
});
