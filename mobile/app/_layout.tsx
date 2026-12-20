import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { Stack, useRouter, useSegments } from 'expo-router';
import { useBottomInset } from '@/hooks/useBottomInset';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { BrandProvider } from '@/context/BrandContext';
import { CartProvider } from '@/context/CartContext';
import { HeaderTitle } from '@/components/HeaderTitle';
import { FirstVisitTour } from '@/components/FirstVisitTour';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { colors, spacing } from '@/constants/theme';
import { signOutUser } from '@/services/auth';

export { ErrorBoundary } from 'expo-router';

SplashScreen.preventAutoHideAsync();

const stackHeaderOptions = {
  headerShown: true,
  headerTintColor: colors.primary,
  headerStyle: { backgroundColor: colors.surface },
  headerTitleStyle: { fontFamily: 'Inter_600SemiBold' as const },
  headerTitle: ({ children }: { children: string }) => <HeaderTitle>{children}</HeaderTitle>,
};

function StackBottomInset({ children }: { children: React.ReactNode }) {
  const segments = useSegments();
  const bottomInset = useBottomInset();
  const root = segments[0];
  const pad = root === '(tabs)' || root === '(auth)' ? 0 : bottomInset;
  return (
    <View style={{ flex: 1, paddingBottom: pad, backgroundColor: colors.background }}>
      {children}
    </View>
  );
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, profile, loading, profileError, refreshProfile } = useAuth();
  const { brand, loading: brandLoading, canWrite, refreshBrand } = useBrand();
  const segments = useSegments();
  const router = useRouter();
  const superAdmin = profile?.role === 'super_admin';
  const inPlatform = segments[0] === 'platform';

  useEffect(() => {
    if (loading) return;

    const inAuth = segments[0] === '(auth)';
    const onRegister = inAuth && segments[1] === 'register';
    const onJoin = inAuth && segments[1] === 'join';
    const onChoose = inAuth && segments[1] === 'choose';

    if (!user && !inAuth) {
      router.replace('/(auth)/login');
      return;
    }

    if (user && profileError) return;

    if (user && superAdmin) {
      if (brandLoading) return;
      if (!brand && !inPlatform) {
        router.replace('/platform');
        return;
      }
      if (inAuth) {
        router.replace(brand ? '/(tabs)' : '/platform');
      }
      return;
    }

    if (user && profile?.pendingApproval) {
      const onPending = inAuth && segments[1] === 'pending';
      if (!onPending) router.replace('/(auth)/pending');
      return;
    }

    // Sin perfil: puede completar el alta de marca o sumarse con código
    if (user && !profile) {
      if (!onRegister && !onJoin && !onChoose) router.replace('/(auth)/choose');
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
  }, [user, profile, loading, profileError, segments, router, superAdmin, brand, brandLoading, inPlatform]);

  const inAuth = segments[0] === '(auth)';
  const authScreen = segments[1];
  const hasBrand =
    !!profile?.brandId || (profile != null && profile.role !== 'super_admin');
  const waitingRoute =
    (!user && !inAuth) ||
    (!!user &&
      !profileError &&
      !profile &&
      authScreen !== 'register' &&
      authScreen !== 'join' &&
      authScreen !== 'choose' &&
      authScreen !== 'pending') ||
    (!!user && !!profile?.pendingApproval && authScreen !== 'pending') ||
    (!!user && !!profile && !profile.pendingApproval && hasBrand && inAuth) ||
    (!!user && superAdmin && !profileError && brandLoading) ||
    (!!user && superAdmin && !brandLoading && !brand && !inPlatform) ||
    (!!user && superAdmin && inAuth);

  if (loading || waitingRoute) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.textSecondary }}>Cargando…</Text>
      </View>
    );
  }

  if (user && (profile?.brandId || (superAdmin && brand)) && brandLoading) {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  if (
    user &&
    brand &&
    !canWrite &&
    !brand.billingExempt &&
    profile?.role !== 'super_admin'
  ) {
    const isOwner = profile?.role === 'owner' || profile?.role === 'admin';
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.background, gap: spacing.md }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text, textAlign: 'center' }}>
          {isOwner ? 'Tu plan no está activo' : 'Tu marca todavía no está activa'}
        </Text>
        <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>
          {isOwner
            ? 'Entrá a controlmas.com.ar para activar o renovar el plan. Después volvé a esta pantalla.'
            : 'El dueño tiene que completar el pago del plan. Cuando lo haga, vas a poder operar.'}
        </Text>
        {isOwner ? (
          <Pressable
            onPress={() => void Linking.openURL('https://controlmas.com.ar/app')}
            style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 14 }}
          >
            <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700' }}>Abrir la web para pagar</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => void refreshBrand()}
          style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 14 }}
        >
          <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700' }}>Ya está activo</Text>
        </Pressable>
        <Pressable onPress={() => void signOutUser()}>
          <Text style={{ color: colors.primary, textAlign: 'center', fontWeight: '600' }}>Cerrar sesión</Text>
        </Pressable>
      </View>
    );
  }

  if (user && profileError) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.background, gap: spacing.md }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text, textAlign: 'center' }}>
          No pudimos abrir tu cuenta
        </Text>
        <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>
          La sesión está iniciada, pero no se pudieron cargar tus datos. Probá de nuevo.
        </Text>
        <Pressable
          onPress={() => void refreshProfile()}
          style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 14 }}
        >
          <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700' }}>Reintentar</Text>
        </Pressable>
        <Pressable onPress={() => void signOutUser()}>
          <Text style={{ color: colors.primary, textAlign: 'center', fontWeight: '600' }}>Cerrar sesión</Text>
        </Pressable>
      </View>
    );
  }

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
  const [splashDone, setSplashDone] = useState(Platform.OS === 'web');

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

  if (!splashDone) {
    return <AnimatedSplash onDone={() => setSplashDone(true)} />;
  }

  return (
    <AuthProvider>
      <BrandProvider>
        <CartProvider>
          <StatusBar style="dark" />
          <AuthGate>
            <StackBottomInset>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="platform" />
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
                name="admin"
                options={{
                  ...stackHeaderOptions,
                  title: 'Panel admin',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="admin-invoices"
                options={{
                  ...stackHeaderOptions,
                  title: 'Ventas con factura',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="admin-branches"
                options={{
                  ...stackHeaderOptions,
                  title: 'Sucursales',
                  headerBackTitle: 'Volver',
                }}
              />
              <Stack.Screen
                name="brand-settings"
                options={{
                  ...stackHeaderOptions,
                  title: 'Mi marca',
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
            </StackBottomInset>
            <FirstVisitTour />
          </AuthGate>
        </CartProvider>
      </BrandProvider>
    </AuthProvider>
  );
}
