import { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import type { Brand, BrandStatus, PlanId } from '@advance-coat/shared';
import {
  PLAN_CATALOG_PRICES_ARS,
  PLAN_DEFINITIONS,
  normalizePlanId,
} from '@advance-coat/shared';
import { PlatformNav } from '@/components/PlatformNav';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { LoadingScreen } from '@/components/ui/EmptyState';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { listBrands } from '@/services/brands';
import {
  adminCreateBrand,
  adminDeleteBrand,
  adminSetBrandBilling,
  fetchPublicPlansConfig,
  getCallableErrorMessage,
  updatePlatformPrices,
  verifyPlatformPricePin,
} from '@/services/billing';
import { signOutUser } from '@/services/auth';
import { formatCurrency } from '@/utils/format';
import { showAlert, showConfirm } from '@/utils/alert';
import { colors, radius, spacing, typography } from '@/constants/theme';

const ADVANCE_BRAND_ID = 'advance-coat';

const PLAN_OPTIONS = Object.values(PLAN_DEFINITIONS).filter((p) => p.id !== 'trial');

const STATUS_OPTIONS: { value: BrandStatus; label: string }[] = [
  { value: 'active', label: 'Activa' },
  { value: 'trial', label: 'Prueba' },
  { value: 'read_only', label: 'Solo lectura' },
  { value: 'past_due', label: 'Pago pendiente' },
  { value: 'inactive', label: 'Inactiva' },
  { value: 'suspended', label: 'Suspendida' },
];

export default function PlatformBrandsScreen() {
  const { profile } = useAuth();
  const { enterBrand, brand: activeBrand, exitBrand } = useBrand();
  const router = useRouter();
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [pricePro, setPricePro] = useState(PLAN_CATALOG_PRICES_ARS.pro);
  const [priceEnterprise, setPriceEnterprise] = useState(PLAN_CATALOG_PRICES_ARS.enterprise);
  const [pricePin, setPricePin] = useState('');
  const [pricesUnlocked, setPricesUnlocked] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newBrandName, setNewBrandName] = useState('');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPlanId, setNewPlanId] = useState<PlanId>('starter');
  const [newExempt, setNewExempt] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, cfg] = await Promise.all([
        listBrands(),
        fetchPublicPlansConfig().catch(() => null),
      ]);
      setBrands(list);
      if (cfg) {
        setPricePro(cfg.prices.pro);
        setPriceEnterprise(cfg.prices.enterprise);
      }
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudieron cargar las marcas');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const stats = useMemo(() => {
    const trial = brands.filter((b) => b.status === 'trial').length;
    const activePaid = brands.filter(
      (b) =>
        (normalizePlanId(b.planId) === 'pro' || normalizePlanId(b.planId) === 'enterprise') &&
        b.status === 'active'
    ).length;
    const mrr = brands.reduce((sum, b) => {
      if (b.status !== 'active' || b.billingExempt) return sum;
      const id = normalizePlanId(b.planId);
      if (id === 'pro') return sum + pricePro;
      if (id === 'enterprise') return sum + priceEnterprise;
      return sum;
    }, 0);
    return { total: brands.length, trial, activePaid, mrr };
  }, [brands, pricePro, priceEnterprise]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return brands;
    return brands.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        (b.slug || '').toLowerCase().includes(q) ||
        (b.email || '').toLowerCase().includes(q)
    );
  }, [brands, query]);

  async function handleEnter(brandId: string) {
    try {
      await enterBrand(brandId);
      router.replace('/(tabs)');
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudo entrar a esa marca'));
    }
  }

  async function handlePlan(brandId: string, planId: PlanId) {
    setSavingId(brandId);
    try {
      await adminSetBrandBilling({
        brandId,
        planId,
        status: planId === 'starter' ? 'trial' : 'active',
        billingExempt: planId === 'custom' ? true : undefined,
      });
      await load();
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudo cambiar el plan'));
    } finally {
      setSavingId(null);
    }
  }

  async function handleStatus(brandId: string, status: BrandStatus) {
    setSavingId(brandId);
    try {
      await adminSetBrandBilling({ brandId, status });
      await load();
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudo cambiar el estado'));
    } finally {
      setSavingId(null);
    }
  }

  async function toggleCustom(brandId: string, next: boolean) {
    setSavingId(brandId);
    try {
      await adminSetBrandBilling({
        brandId,
        billingExempt: next,
        customAccess: next,
        status: next ? 'active' : undefined,
      });
      await load();
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudo actualizar el acceso'));
    } finally {
      setSavingId(null);
    }
  }

  async function handleCreate() {
    if (!newBrandName.trim() || !newOwnerName.trim() || !newEmail.trim() || newPassword.length < 6) {
      showAlert('Error', 'Completá marca, dueño, email y una contraseña de al menos 6 caracteres');
      return;
    }
    setCreating(true);
    try {
      const created = await adminCreateBrand({
        brandName: newBrandName.trim(),
        ownerName: newOwnerName.trim(),
        email: newEmail.trim().toLowerCase(),
        password: newPassword,
        phone: newPhone.trim() || undefined,
        planId: newPlanId,
        billingExempt: newExempt || newPlanId === 'custom',
        status: newExempt || newPlanId === 'custom' ? 'active' : undefined,
      });
      showAlert('Marca creada', `${created.slug} · ${created.email}`);
      setShowCreate(false);
      setNewBrandName('');
      setNewOwnerName('');
      setNewEmail('');
      setNewPassword('');
      setNewPhone('');
      setNewPlanId('starter');
      setNewExempt(false);
      await load();
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudo crear la marca'));
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(brand: Brand) {
    if (brand.id === ADVANCE_BRAND_ID) {
      showAlert('No se puede', 'Advance Coat no se puede eliminar.');
      return;
    }
    const ok = await showConfirm(
      'Eliminar marca',
      `Vas a eliminar ${brand.name} y sus usuarios. Esto no se puede deshacer.`,
      'Eliminar'
    );
    if (!ok) return;
    setSavingId(brand.id);
    try {
      const result = await adminDeleteBrand(brand.id);
      showAlert(
        'Listo',
        `Eliminada ${brand.name}${result.deletedUsers ? ` · ${result.deletedUsers} usuario(s)` : ''}`
      );
      await load();
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudo eliminar la marca'));
    } finally {
      setSavingId(null);
    }
  }

  if (loading && brands.length === 0) return <LoadingScreen />;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <PlatformNav />
      <Text style={styles.hello}>Hola {profile?.name?.split(' ')[0] ?? 'Admin'}</Text>
      <Text style={styles.lead}>Marcas, planes y accesos de Control+.</Text>

      {activeBrand ? (
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Estás dentro de {activeBrand.name}</Text>
          <Button title="Seguir en esa marca" onPress={() => router.replace('/(tabs)')} />
          <Button
            title="Salir de la marca"
            variant="outline"
            onPress={() => void exitBrand()}
            style={{ marginTop: spacing.sm }}
          />
        </Card>
      ) : null}

      <View style={styles.stats}>
        <Stat label="Comercios" value={String(stats.total)} />
        <Stat label="En prueba" value={String(stats.trial)} />
        <Stat label="Pagos activos" value={String(stats.activePaid)} />
        <Stat label="Ingreso" value={formatCurrency(stats.mrr)} />
      </View>

      <Card style={styles.card}>
        <Text style={styles.cardTitle}>Precios públicos</Text>
        {!pricesUnlocked ? (
          <>
            <Input
              label="Clave"
              value={pricePin}
              onChangeText={setPricePin}
              secureTextEntry
              keyboardType="numeric"
            />
            <Button
              title="Ver precios"
              disabled={!pricePin}
              onPress={() => {
                void verifyPlatformPricePin(pricePin)
                  .then(() => setPricesUnlocked(true))
                  .catch((err) =>
                    showAlert('Error', getCallableErrorMessage(err, 'No se pudo abrir el cambio de precios'))
                  );
              }}
            />
          </>
        ) : (
          <>
            <Input
              label="Pro"
              value={String(pricePro)}
              onChangeText={(v) => setPricePro(Number(v) || 0)}
              keyboardType="numeric"
            />
            <Input
              label="Empresa"
              value={String(priceEnterprise)}
              onChangeText={(v) => setPriceEnterprise(Number(v) || 0)}
              keyboardType="numeric"
            />
            <Button
              title="Guardar precios"
              onPress={() => {
                void updatePlatformPrices({ pro: pricePro, enterprise: priceEnterprise, pin: pricePin })
                  .then(() =>
                    showAlert(
                      'Listo',
                      `Precios guardados: Pro ${formatCurrency(pricePro)} · Empresa ${formatCurrency(priceEnterprise)}`
                    )
                  )
                  .catch((err) =>
                    showAlert('Error', getCallableErrorMessage(err, 'No se pudieron guardar los precios'))
                  );
              }}
            />
          </>
        )}
      </Card>

      <Input label="Buscar marca" value={query} onChangeText={setQuery} placeholder="Nombre, slug o email" />
      <Button
        title={showCreate ? 'Cerrar formulario' : 'Nueva marca'}
        variant={showCreate ? 'outline' : 'primary'}
        onPress={() => setShowCreate((v) => !v)}
      />

      {showCreate ? (
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Crear marca</Text>
          <Input label="Marca" value={newBrandName} onChangeText={setNewBrandName} />
          <Input label="Dueño" value={newOwnerName} onChangeText={setNewOwnerName} />
          <Input
            label="Email"
            value={newEmail}
            onChangeText={setNewEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <Input label="Contraseña" value={newPassword} onChangeText={setNewPassword} secureTextEntry />
          <Input label="Teléfono" value={newPhone} onChangeText={setNewPhone} keyboardType="phone-pad" />
          <Text style={styles.fieldLabel}>Plan</Text>
          <View style={styles.chips}>
            {PLAN_OPTIONS.map((plan) => (
              <Chip
                key={plan.id}
                label={plan.name}
                active={newPlanId === plan.id}
                onPress={() => setNewPlanId(plan.id)}
              />
            ))}
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Acceso personalizado</Text>
            <Switch value={newExempt} onValueChange={setNewExempt} />
          </View>
          <Button title="Crear marca" onPress={() => void handleCreate()} loading={creating} />
        </Card>
      ) : null}

      {visible.map((b) => (
        <Card key={b.id} style={styles.card}>
          <Text style={styles.brandName}>{b.name}</Text>
          <Text style={styles.meta}>
            {b.slug} · {PLAN_DEFINITIONS[normalizePlanId(b.planId)]?.name || b.planId} · {b.status}
          </Text>
          {b.email ? <Text style={styles.meta}>{b.email}</Text> : null}
          <View style={styles.actions}>
            <Button title="Entrar" size="sm" onPress={() => void handleEnter(b.id)} />
            {b.id !== ADVANCE_BRAND_ID ? (
              <Button
                title="Eliminar"
                size="sm"
                variant="danger"
                disabled={savingId === b.id}
                onPress={() => void handleDelete(b)}
              />
            ) : null}
          </View>
          <Text style={styles.fieldLabel}>Plan</Text>
          <View style={styles.chips}>
            {PLAN_OPTIONS.map((plan) => (
              <Chip
                key={plan.id}
                label={plan.name}
                active={normalizePlanId(b.planId) === plan.id}
                disabled={savingId === b.id}
                onPress={() => void handlePlan(b.id, plan.id)}
              />
            ))}
          </View>
          <Text style={styles.fieldLabel}>Estado</Text>
          <View style={styles.chips}>
            {STATUS_OPTIONS.map((status) => (
              <Chip
                key={status.value}
                label={status.label}
                active={b.status === status.value}
                disabled={savingId === b.id}
                onPress={() => void handleStatus(b.id, status.value)}
              />
            ))}
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Acceso personalizado</Text>
            <Switch
              value={Boolean(b.billingExempt || b.customAccess)}
              disabled={savingId === b.id}
              onValueChange={(next) => void toggleCustom(b.id, next)}
            />
          </View>
        </Card>
      ))}

      <Button
        title="Cerrar sesión"
        variant="outline"
        onPress={() => void signOutUser()}
        style={{ marginTop: spacing.md }}
      />
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function Chip({
  label,
  active,
  disabled,
  onPress,
}: {
  label: string;
  active: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.chip, active && styles.chipActive, disabled && styles.chipDisabled]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.sm },
  hello: { ...typography.h2, fontFamily: 'Inter_700Bold', color: colors.text },
  lead: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.sm },
  card: { marginTop: spacing.sm },
  cardTitle: { ...typography.h3, fontFamily: 'Inter_600SemiBold', color: colors.text, marginBottom: spacing.sm },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statLabel: { ...typography.caption, color: colors.textMuted },
  statValue: { ...typography.h3, fontFamily: 'Inter_700Bold', color: colors.text, marginTop: 4 },
  brandName: { ...typography.h3, fontFamily: 'Inter_700Bold', color: colors.text },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  fieldLabel: {
    ...typography.caption,
    fontFamily: 'Inter_600SemiBold',
    color: colors.textSecondary,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipDisabled: { opacity: 0.5 },
  chipText: { ...typography.caption, color: colors.text },
  chipTextActive: { color: colors.white, fontFamily: 'Inter_600SemiBold' },
  switchRow: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  switchLabel: { ...typography.body, color: colors.text, flex: 1, paddingRight: spacing.sm },
});
