import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { Card } from '@/components/ui/Card';
import { LoadingScreen } from '@/components/ui/EmptyState';
import { colors, spacing, typography } from '@/constants/theme';

export default function AdminHubScreen() {
  const { profile } = useAuth();
  const { brand, isBrandAdmin, loading } = useBrand();
  const router = useRouter();

  if (loading) return <LoadingScreen />;
  if (!isBrandAdmin) return <Redirect href="/(tabs)/profile" />;
  if (!brand) {
    return profile?.role === 'super_admin' ? <Redirect href="/platform" /> : <LoadingScreen />;
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.hello}>Hola, {profile?.name?.split(' ')[0] ?? 'Admin'}</Text>
      <Text style={styles.lead}>Panel de {brand.name}: facturas, cobros, sucursales, usuarios y marca.</Text>
      <Card>
        <MenuItem icon="receipt-long" label="Ventas con factura" hint="Pendientes de emitir" onPress={() => router.push('/admin-invoices')} />
        <MenuItem icon="payments" label="Formas de pago" hint="Medios que aparecen al cobrar" onPress={() => router.push('/brand-settings')} />
        <MenuItem icon="store" label="Sucursales" hint="Locales de la marca" onPress={() => router.push('/admin-branches')} />
        <MenuItem icon="people" label="Usuarios" hint="Crear, aprobar y cambiar roles" onPress={() => router.push('/users')} />
        <MenuItem icon="storefront" label="Mi marca" hint="Logo, datos, código y Telegram" onPress={() => router.push('/brand-settings')} />
      </Card>
    </ScrollView>
  );
}

function MenuItem({
  icon,
  label,
  hint,
  onPress,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  hint: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.item} onPress={onPress}>
      <MaterialIcons name={icon} size={22} color={colors.primary} />
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <MaterialIcons name="chevron-right" size={22} color={colors.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  hello: { ...typography.h2, fontFamily: 'Inter_700Bold', color: colors.text },
  lead: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.md },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  label: { ...typography.body, fontFamily: 'Inter_600SemiBold', color: colors.text },
  hint: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
});
