import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  TouchableOpacity,
} from 'react-native';
import { Link } from 'expo-router';
import { Logo } from '@/components/Logo';
import { AuthScreen } from '@/components/AuthScreen';
import { GoogleSignInButton } from '@/components/GoogleSignInButton';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { signIn, resetPassword, getAuthErrorMessage } from '@/services/auth';
import { colors, spacing, typography, radius, shadows } from '@/constants/theme';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validateLogin = () => {
    const newErrors: Record<string, string> = {};
    if (!email.trim()) newErrors.email = 'Ingresá tu email';
    if (!password) newErrors.password = 'Ingresá tu contraseña';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleLogin = async () => {
    if (!validateLogin()) return;
    setLoading(true);
    try {
      await signIn(email, password);
    } catch (error: unknown) {
      Alert.alert('Error', getAuthErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      Alert.alert('Email requerido', 'Ingresá tu email para recuperar la contraseña');
      return;
    }
    try {
      await resetPassword(email);
      Alert.alert('Listo', 'Te enviamos un email para restablecer tu contraseña');
    } catch {
      Alert.alert('Error', 'No se pudo enviar el email de recuperación');
    }
  };

  return (
    <AuthScreen>
          <View style={styles.card}>
            <Logo size="lg" />
            <Text style={styles.welcome}>Iniciar sesión</Text>
            <Text style={styles.subtitle}>
              Entrá con el email de tu marca o el que te asignó tu administrador.
            </Text>

            <Input
              label="E-mail"
              value={email}
              onChangeText={setEmail}
              placeholder="nombre@ejemplo.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              error={errors.email}
            />
            <Input
              label="Contraseña"
              value={password}
              onChangeText={setPassword}
              placeholder="Tu contraseña"
              secureTextEntry
              autoComplete="password"
              error={errors.password}
            />

            <Button
              title="Ingresar"
              onPress={handleLogin}
              loading={loading}
              size="lg"
              style={styles.mainButton}
            />
            <GoogleSignInButton />

            <TouchableOpacity onPress={handleForgotPassword}>
              <Text style={styles.link}>¿Olvidaste tu contraseña?</Text>
            </TouchableOpacity>

            <View style={styles.accountLinks}>
              <Text style={styles.hint}>
                ¿Sos empleado?{' '}
                <Link href="/(auth)/join" style={styles.linkInline}>
                  Sumarme con código
                </Link>
              </Text>
              <Text style={styles.hint}>
                ¿Sos dueño de un negocio?{' '}
                <Link href="/(auth)/register" style={styles.linkInline}>
                  Registrá tu marca
                </Link>
              </Text>
            </View>
          </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
    ...shadows.md,
  },
  welcome: {
    ...typography.h2,
    fontFamily: 'Inter_700Bold',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  subtitle: {
    ...typography.bodySmall,
    fontFamily: 'Inter_400Regular',
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  mainButton: {
    marginTop: spacing.sm,
    width: '100%',
  },
  link: {
    ...typography.bodySmall,
    fontFamily: 'Inter_500Medium',
    color: colors.accent,
    textAlign: 'center',
    marginTop: spacing.lg,
  },
  accountLinks: {
    marginTop: spacing.lg,
    gap: spacing.md,
  },
  hint: {
    ...typography.body,
    fontFamily: 'Inter_400Regular',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  linkInline: {
    color: colors.accent,
    fontFamily: 'Inter_700Bold',
    fontSize: 16,
  },
});
