import React, { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { requestPermissions, startTracking } from '@/lib/location';
import { colors, spacing } from '@/theme';
import { Button } from '@/components/ui';

// ADR-034: explicación antes de pedir la ubicación en segundo plano
// (requisito de Google Play: "prominent disclosure").
export default function LocationDisclosure() {
  const router = useRouter();
  const [result, setResult] = useState<'denied' | 'foreground' | null>(null);
  const [busy, setBusy] = useState(false);

  const allow = async () => {
    setBusy(true);
    const permission = await requestPermissions();
    setBusy(false);
    if (permission === 'background') {
      await startTracking();
      router.back();
    } else {
      setResult(permission === 'denied' ? 'denied' : 'foreground');
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.title}>Tu ubicación mientras estás conectado</Text>
        <Text style={styles.body}>
          ObraYa Delivery usa tu ubicación <Text style={styles.bold}>aunque la app esté cerrada o el celular bloqueado</Text>, pero
          solo mientras estás <Text style={styles.bold}>conectado</Text>, para:
        </Text>
        <Text style={styles.item}>• Ofrecerte primero los pedidos de los locales más cercanos.</Text>
        <Text style={styles.item}>• Mostrarle al comprador por dónde viene su entrega.</Text>
        <Text style={styles.body}>
          Al desconectarte deja de usarla. No se comparte con nadie fuera de ObraYa y el comercio y comprador de tu pedido.
        </Text>
        <Text style={styles.body}>
          En la próxima pantalla elegí <Text style={styles.bold}>“Permitir siempre”</Text> (o “Permitir todo el tiempo” en Android).
        </Text>

        {result === 'foreground' && (
          <Text style={styles.warn}>
            Elegiste solo “mientras se usa la app”: te vamos a ofrecer pedidos cercanos solo con la app abierta. Podés cambiarlo en la
            configuración del celular.
          </Text>
        )}
        {result === 'denied' && (
          <Text style={styles.warn}>
            Sin ubicación igual podés trabajar, pero vas a tener menos prioridad en las ofertas. Podés activarla en la configuración
            del celular.
          </Text>
        )}

        <View style={{ flex: 1 }} />
        {result ? (
          <>
            <Button title="Abrir configuración" tone="neutral" onPress={() => Linking.openSettings()} />
            <Button title="Seguir" onPress={() => router.back()} style={{ marginTop: spacing.sm }} />
          </>
        ) : (
          <>
            <Button title="Continuar" onPress={allow} loading={busy} />
            <Button title="Ahora no" tone="ghost" onPress={() => router.back()} style={{ marginTop: spacing.sm }} />
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  container: { flex: 1, padding: spacing.xl, gap: spacing.md },
  title: { fontSize: 22, fontWeight: '800', color: colors.slate900 },
  body: { fontSize: 15, color: colors.slate700, lineHeight: 22 },
  bold: { fontWeight: '700' },
  item: { fontSize: 15, color: colors.slate700, lineHeight: 22, paddingLeft: spacing.sm },
  warn: { fontSize: 14, color: colors.amber600, backgroundColor: '#fffbeb', padding: spacing.md, borderRadius: 12 },
});
