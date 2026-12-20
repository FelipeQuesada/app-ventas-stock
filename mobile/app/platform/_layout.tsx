import { Redirect, Stack } from 'expo-router';
import { HeaderTitle } from '@/components/HeaderTitle';
import { useAuth } from '@/context/AuthContext';
import { colors } from '@/constants/theme';

export default function PlatformLayout() {
  const { profile, loading } = useAuth();

  if (!loading && profile && profile.role !== 'super_admin') {
    return <Redirect href="/(tabs)" />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerTintColor: colors.primary,
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { fontFamily: 'Inter_600SemiBold' },
        headerTitle: ({ children }) => <HeaderTitle>{children}</HeaderTitle>,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Panel de plataforma' }} />
      <Stack.Screen name="stats" options={{ title: 'Estadísticas' }} />
      <Stack.Screen name="clients" options={{ title: 'Clientes' }} />
      <Stack.Screen name="admins" options={{ title: 'Super admins' }} />
    </Stack>
  );
}
