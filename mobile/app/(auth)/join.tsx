import React, { useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { Logo } from '@/components/Logo';
import { AuthScreen } from '@/components/AuthScreen';
import { GoogleSignInButton } from '@/components/GoogleSignInButton';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import {
  registerEmployeeWithInviteCode,
  getAuthErrorMessage,
} from '@/services/auth';
import { useAuth } from '@/context/AuthContext';
import { colors, spacing, typography, radius, shadows } from '@/constants/theme';

export default function JoinScreen() {
  const router = useRouter();
  const { user, refreshProfile } = useAuth();
  const [name, setName] = useState(user?.displayName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [loading, setLoading] = useState(false);
  const googleSession = Boolean(user?.email);

  const handleJoin = async () => {
    const resolvedEmail = (googleSession ? user?.email : email) ?? '';
    if (!name.trim() || !resolvedEmail.trim() || (!googleSession && password.length < 6) || inviteCode.trim().length < 4) {
      Alert.alert(
        'Faltan datos',
        googleSession
          ? 'Completá tu nombre y el código de marca'
          : 'Completá nombre, email, contraseña (mín. 6) y el código de marca'
      );
      return;
    }
    setLoading(true);
    try {
      const result = await registerEmployeeWithInviteCode({
        email: resolvedEmail,
        password,
        name,
        inviteCode,
      });
      await refreshProfile();
      Alert.alert(
        'Pedido enviado',
        `Te sumaste a ${result.brandName}. Cuando el admin te apruebe vas a poder entrar.`
      );
      router.replace('/(auth)/pending');
    } catch (error) {
      Alert.alert('Error', getAuthErrorMessage(error));
      await refreshProfile().catch(() => undefined);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScreen>
      <View style={styles.card}>
        <Logo size="lg" />
        <Text style={styles.title}>Sumarme a una marca</Text>
        <Text style={styles.subtitle}>
          Pedile el código a tu administrador. Quedás pendiente hasta que te aprueben.
        </Text>
        <Input label="Tu nombre" value={name} onChangeText={setName} placeholder="Nombre" />
        {!googleSession ? (
          <>
            <Input
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <Input
              label="Contraseña"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="Mínimo 6 caracteres"
            />
          </>
        ) : (
          <Text style={styles.subtitle}>
            Google confirmó {user?.email}. Igual tenés que poner el código de tu marca.
          </Text>
        )}
        <Input
          label="Código de marca"
          value={inviteCode}
          onChangeText={(t) => setInviteCode(t.toUpperCase())}
          autoCapitalize="characters"
          placeholder="Ej. K7M2QX"
        />
        <Button title="Enviar solicitud" onPress={() => void handleJoin()} loading={loading} />
        {!googleSession ? <GoogleSignInButton /> : null}
        {googleSession ? (
          <Link href="/(auth)/register" asChild>
            <Text style={styles.link}>Soy dueño · Completar datos de mi marca</Text>
          </Link>
        ) : (
          <Link href="/(auth)/login" asChild>
            <Text style={styles.link}>Ya tengo cuenta · Iniciar sesión</Text>
          </Link>
        )}
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    ...shadows.md,
  },
  title: {
    ...typography.h2,
    textAlign: 'center',
    color: colors.text,
    marginTop: spacing.sm,
  },
  subtitle: {
    ...typography.body,
    textAlign: 'center',
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  link: {
    textAlign: 'center',
    color: colors.primary,
    fontWeight: '600',
    marginTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
});
