import { View, Text, StyleSheet } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { Logo } from '@/components/Logo';
import { AuthScreen } from '@/components/AuthScreen';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { signOutUser } from '@/services/auth';
import { colors, spacing, typography, radius, shadows } from '@/constants/theme';

export default function ChooseAccountScreen() {
  const router = useRouter();
  const { user, loading } = useAuth();

  if (!loading && !user) return <Redirect href="/(auth)/login" />;

  return (
    <AuthScreen>
      <View style={styles.card}>
        <Logo size="lg" />
        <Text style={styles.title}>¿Cómo vas a usar Control+?</Text>
        <Text style={styles.subtitle}>
          Google confirmó {user?.email ?? 'tu email'}. La cuenta queda creada, pero todavía tenés que
          completar el alta.
        </Text>
        <Button
          title="Soy dueño: completar datos de mi marca"
          onPress={() => router.push('/(auth)/register')}
          size="lg"
        />
        <Button
          title="Soy empleado: poner el código"
          variant="outline"
          onPress={() => router.push('/(auth)/join')}
          size="lg"
        />
        <Text style={styles.note}>
          El dueño carga los datos del negocio. El empleado necesita el código que le pasa su
          administrador.
        </Text>
        <Text style={styles.link} onPress={() => void signOutUser()}>
          Usar otra cuenta
        </Text>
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
  note: {
    ...typography.bodySmall,
    textAlign: 'center',
    color: colors.textSecondary,
    marginTop: spacing.sm,
  },
  link: {
    textAlign: 'center',
    color: colors.primary,
    fontWeight: '600',
    marginTop: spacing.sm,
  },
});
