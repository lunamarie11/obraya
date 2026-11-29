import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { apiError, login } from '@/lib/api';
import { WEB_URL } from '@/lib/config';
import { colors, spacing } from '@/theme';
import { Button, ErrorText } from '@/components/ui';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setLoading(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(apiError(err, 'No pudimos ingresar. Revisá el email y la contraseña.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>ObraYa</Text>
          <Text style={styles.subtitle}>Delivery</Text>
        </View>
        <Text style={styles.label}>Email</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          style={styles.input}
          placeholder="tu@email.com"
        />
        <Text style={styles.label}>Contraseña</Text>
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          style={styles.input}
          placeholder="••••••••"
        />
        {error && <ErrorText>{error}</ErrorText>}
        <Button title="Ingresar" onPress={submit} loading={loading} disabled={!email || !password} style={{ marginTop: spacing.lg }} />
        <Button
          title="¿No tenés cuenta? Registrate"
          tone="ghost"
          onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/delivery/register`)}
          style={{ marginTop: spacing.sm }}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate50 },
  container: { flex: 1, justifyContent: 'center', padding: spacing.xl },
  logo: { alignItems: 'center', marginBottom: spacing.xxl },
  logoText: { fontSize: 34, fontWeight: '900', color: colors.primary },
  subtitle: { fontSize: 16, fontWeight: '700', color: colors.slate700 },
  label: { fontSize: 13, fontWeight: '600', color: colors.slate500, marginTop: spacing.md, marginBottom: 6 },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.slate200,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 16,
  },
});
