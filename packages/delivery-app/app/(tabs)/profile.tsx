import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { WEB_URL } from '@/lib/config';
import { stopTracking } from '@/lib/location';
import { unregisterPush } from '@/lib/push';
import { clearSession, useSession } from '@/lib/session';
import { colors, spacing } from '@/theme';
import { Button, Card, Title, styles as ui } from '@/components/ui';

const VERIFICATION: Record<string, string> = {
  pending: 'Falta mandar tu documentación',
  in_review: 'Documentación en revisión',
  approved: 'Cuenta verificada',
  rejected: 'Hay que corregir tu documentación',
};

export default function ProfileScreen() {
  const qc = useQueryClient();
  const { session } = useSession();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get('/delivery-profile').then((r) => r.data) });
  const p = profile.data;
  const areas: string[] = p?.areas?.map((a: { name: string }) => a.name) ?? [];

  const logout = async () => {
    // Desconectado, sin GPS y sin avisos en este celular.
    await api.put('/delivery-profile/availability', { available: false }).catch(() => undefined);
    await stopTracking().catch(() => undefined);
    await unregisterPush();
    await clearSession();
    qc.clear();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Title>Perfil</Title>
        <Card>
          <Text style={styles.name}>
            {session?.firstName} {session?.lastName}
          </Text>
          <Text style={ui.muted}>{session?.email}</Text>
          {p && <Text style={[ui.body, { marginTop: spacing.sm }]}>Vehículo: {p.vehicleType}</Text>}
        </Card>

        <Card>
          <Text style={styles.label}>Verificación</Text>
          <Text style={ui.body}>{p ? VERIFICATION[p.verificationStatus] ?? p.verificationStatus : '…'}</Text>
          <Button
            title="Ver o actualizar documentos"
            tone="neutral"
            onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/delivery/verification`)}
            style={{ marginTop: spacing.md }}
          />
        </Card>

        <Card>
          <Text style={styles.label}>Barrios de trabajo</Text>
          <Text style={ui.body}>
            {areas.length ? areas.join(', ') : p?.zipCodes?.length ? `${p.zipCodes.length} códigos postales` : 'Sin barrios'}
          </Text>
          <Button
            title="Cambiar barrios"
            tone="neutral"
            onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/delivery/orders`)}
            style={{ marginTop: spacing.md }}
          />
        </Card>

        <Button title="Cerrar sesión" tone="ghost" onPress={logout} style={{ marginTop: spacing.lg }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate50 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  name: { fontSize: 18, fontWeight: '800', color: colors.slate900 },
  label: { fontSize: 13, fontWeight: '700', color: colors.slate500, marginBottom: 4 },
});
