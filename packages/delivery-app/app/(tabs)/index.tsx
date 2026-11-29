import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Order } from '@obraya/shared';
import { api, apiError, formatARS } from '@/lib/api';
import { WEB_URL } from '@/lib/config';
import { currentPermission, startTracking, stopTracking } from '@/lib/location';
import { registerForPush, type PushResult } from '@/lib/push';
import { colors, spacing } from '@/theme';
import { Button, Card, ErrorText, Pill, Title, styles as ui } from '@/components/ui';
import { OfferCard } from '@/components/OfferCard';

interface Profile {
  firstName: string;
  vehicleType: string;
  isAvailable: boolean;
  verificationStatus: 'pending' | 'in_review' | 'approved' | 'rejected';
  orderBlockReason: string | null;
  zipCodes: string[];
  areas: Array<{ name: string }>;
}

const DISCLOSURE_SEEN = 'locationDisclosureSeen';

export default function OrdersScreen() {
  const qc = useQueryClient();
  const router = useRouter();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get('/delivery-profile').then((r) => r.data as Profile) });
  const p = profile.data;
  const canWork = !!p?.isAvailable && !p?.orderBlockReason;

  const available = useQuery({
    queryKey: ['available'],
    queryFn: () => api.get('/delivery-orders/available').then((r) => r.data as Order[]),
    enabled: !!p && !p.orderBlockReason,
    refetchInterval: 20_000,
  });

  // Avisos push: se registran una vez por sesión (ADR-034).
  const [push, setPush] = useState<PushResult | null>(null);
  useEffect(() => {
    registerForPush().then(setPush).catch(() => setPush('unavailable'));
  }, []);

  // Conectado → GPS en segundo plano; desconectado → se apaga.
  useEffect(() => {
    if (!p) return;
    if (canWork) startTracking().catch(() => undefined);
    else stopTracking().catch(() => undefined);
  }, [p, canWork]);

  const toggle = useMutation({
    mutationFn: async (next: boolean) => {
      await api.put('/delivery-profile/availability', { available: next });
      if (next && (await currentPermission()) !== 'background' && !(await AsyncStorage.getItem(DISCLOSURE_SEEN))) {
        await AsyncStorage.setItem(DISCLOSURE_SEEN, '1');
        router.push('/location-disclosure');
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });

  const claim = useMutation({
    mutationFn: (id: string) => api.post(`/delivery-orders/${id}/claim`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['available'] });
      qc.invalidateQueries({ queryKey: ['mine'] });
      router.navigate('/mine');
    },
    onError: () => qc.invalidateQueries({ queryKey: ['available'] }),
  });

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={profile.isRefetching || available.isRefetching}
            onRefresh={() => {
              profile.refetch();
              available.refetch();
            }}
          />
        }
      >
        <Title>Hola{p ? `, ${p.firstName}` : ''}</Title>

        {p?.orderBlockReason ? (
          <Card style={{ backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa' }}>
            <Text style={styles.bannerTitle}>{p.orderBlockReason}</Text>
            <Button
              title={p.verificationStatus === 'approved' ? 'Actualizar documento' : 'Ir a verificación'}
              onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/delivery/verification`)}
              style={{ marginTop: spacing.md }}
            />
          </Card>
        ) : null}

        {p && (
          <Card>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.status}>{p.isAvailable ? '● Conectado' : '○ Desconectado'}</Text>
                <Text style={ui.muted}>
                  {p.isAvailable ? 'Te ofrecemos pedidos de tus barrios.' : 'No te llegan ofertas ni avisos.'}
                </Text>
              </View>
              <Switch
                value={p.isAvailable}
                onValueChange={(v) => toggle.mutate(v)}
                disabled={toggle.isPending}
                trackColor={{ true: '#10b981', false: colors.slate300 }}
                accessibilityLabel="Conectado"
              />
            </View>
            {push === 'denied' && (
              <Text style={[ui.muted, { marginTop: spacing.sm }]}>
                Tenés las notificaciones apagadas: habilitalas en la configuración del celular para enterarte de las ofertas.
              </Text>
            )}
            {toggle.isError && <ErrorText>{apiError(toggle.error, 'No se pudo cambiar.')}</ErrorText>}
          </Card>
        )}

        <OfferCard enabled={canWork} />

        <Text style={styles.section}>Disponibles</Text>
        {claim.isError && <ErrorText>{apiError(claim.error, 'No se pudo tomar el pedido.')}</ErrorText>}
        {available.data?.length === 0 && (
          <Card>
            <Text style={ui.muted}>
              {p && !p.areas?.length && !p.zipCodes?.length
                ? 'Elegí tus barrios de trabajo en tu perfil para ver pedidos.'
                : 'No hay pedidos disponibles ahora. Te avisamos cuando haya.'}
            </Text>
          </Card>
        )}
        {available.data?.map((o) => {
          const items = o.items?.reduce((s, it) => s + it.quantity, 0) ?? 0;
          return (
            <Card key={o.id}>
              <Text style={styles.orderTitle}>Pedido #{o.orderNumber}</Text>
              {o.deliveryAddress && (
                <Text style={ui.body}>
                  {o.deliveryAddress.street}, {o.deliveryAddress.city}
                </Text>
              )}
              <Text style={ui.muted}>
                {items} ítems · {(o as any).weightIncomplete ? 'grande' : `${Number((o as any).totalWeightKg ?? 0)} kg`}
              </Text>
              <View style={[styles.row, { gap: spacing.sm, marginVertical: spacing.sm, flexWrap: 'wrap' }]}>
                {o.deliveryPay && <Pill text={`Ganás ${formatARS(o.deliveryPay.earning)}`} color="#047857" bg="#ecfdf5" />}
                {o.deliveryPay && o.deliveryPay.cashToCollect > 0 && (
                  <Pill text={`Cobrás ${formatARS(o.deliveryPay.cashToCollect)} en efectivo`} color={colors.amber600} bg="#fffbeb" />
                )}
              </View>
              <Button title="Tomar pedido" onPress={() => claim.mutate(o.id)} loading={claim.isPending && claim.variables === o.id} />
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate50 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  row: { flexDirection: 'row', alignItems: 'center' },
  status: { fontSize: 16, fontWeight: '800', color: colors.slate900 },
  bannerTitle: { fontSize: 15, fontWeight: '700', color: colors.slate900 },
  section: { fontSize: 15, fontWeight: '800', color: colors.slate700, marginVertical: spacing.sm },
  orderTitle: { fontSize: 15, fontWeight: '800', color: colors.slate900, marginBottom: 4 },
});
