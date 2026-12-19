import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { BrandProvider } from '@/context/BrandContext';
import { CartProvider } from '@/context/CartContext';
import { HeaderTitle } from '@/components/HeaderTitle';
import { FirstVisitTour } from '@/components/FirstVisitTour';
import { colors } from '@/constants/theme';

export { ErrorBoundary } from 'expo-router';

SplashScreen.preventAutoHideAsync();

const stackHeaderOptions = {
  headerShown: true,
  headerTintColor: colors.primary,
  headerStyle: { backgroundColor: colors.surface },
  headerTitleStyle: { fontFamily: 'Inter_600SemiBold' as const },
  headerTitle: ({ children }: { children: string }) => <HeaderTitle>{children}</HeaderTitle>,
};

function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, profile, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;

    const inAuth = segments[0] === '(auth)';
    const onRegister = inAuth && segments[1] === 'register';

    if (!user && !inAuth) {
      router.replace('/(auth)/login');
      return;
    }

    if (user && profile?.pendingApproval) {
      const onPending = inAuth && segments[1] === 'pending';
      if (!onPending) router.replace('/(auth)/pending');
      return;
    }

    // Sin perfil: puede completar registro de marca
    if (user && !profile) {
      if (!onRegister) router.replace('/(auth)/register');
      return;
    }

    // Legacy Advance: sin brandId aún se considera Advance (AuthContext lo sella)
    const hasBrand =
      !!profile?.brandId ||
      (profile != null && profile.role !== 'super_admin');

    if (user && !hasBrand) {
      if (!onRegister) router.replace('/(auth)/register');
      return;
    }

    if (user && hasBrand && inAuth) {
      router.replace('/(tabs)');
    }
  }, [user, profile, loading, segments, router]);

  return <>{children}</>;
}

const nativeFonts = {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
};

export default function RootLayout() {
  // En web Inter ya viene por CDN (+html.tsx). useFonts + fontfaceobserver
  // suele tirar "6000ms timeout exceeded" y no hace falta.
  const [fontsLoaded, fontError] = useFonts(Platform.OS === 'web' ? {} : nativeFonts);

  const ready = Platform.OS === 'web' || fontsLoaded || !!fontError;

  useEffect(() => {
    if (fontError) {
      console.warn('No se pudieron cargar las fuentes Inter; se usan las del sistema.', fontError);
    }
  }, [fontError]);

  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync();
    }
  }, [ready]);

  if (!ready) return null;

  return (
    <AuthProvider>
      <BrandProvider>
        <CartProvider>
          <StatusBar style="dark" />
          <AuthGate>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="(tabs)" />
              <Stack.Screen
                name="product/[id]"
                options={{
                  ...stackHeaderOptions,
                  title: 'Producto',
                }}
              />
              <Stack.Screen
                name="stock"
                options={{
                  ...stackHeaderOptions,
                  title: 'Control de Stock',
                }}
              />
              <Stack.Screen
                name="sales-list"
                options={{
                  ...stackHeaderOptions,
                  title: 'Ventas',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="customers"
                options={{
                  ...stackHeaderOptions,
                  title: 'Clientes',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="customer/[id]"
                options={{
                  ...stackHeaderOptions,
                  title: 'Historial del cliente',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="presupuesto"
                options={{
                  ...stackHeaderOptions,
                  title: 'Presupuesto',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="presupuesto-list"
                options={{
                  ...stackHeaderOptions,
                  title: 'Historial presupuestos',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="caja-list"
                options={{
                  ...stackHeaderOptions,
                  title: 'Historial de caja',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="caja-register"
                options={{
                  ...stackHeaderOptions,
                  title: 'Día faltante',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="caja-edit/[date]"
                options={{
                  ...stackHeaderOptions,
                  title: 'Editar caja',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="sale/[id]"
                options={{
                  ...stackHeaderOptions,
                  title: 'Editar venta',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="users"
                options={{
                  ...stackHeaderOptions,
                  title: 'Usuarios',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="flex"
                options={{
                  ...stackHeaderOptions,
                  title: 'Flex',
                  headerBackTitle: 'Volver',
                }}
              />
            </Stack>
            <FirstVisitTour />
          </AuthGate>
        </CartProvider>
      </BrandProvider>
    </AuthProvider>
  );
}
