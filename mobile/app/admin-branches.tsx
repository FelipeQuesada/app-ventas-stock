import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, useFocusEffect } from 'expo-router';
import type { Branch } from '@advance-coat/shared';
import { useBrand } from '@/context/BrandContext';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { LoadingScreen } from '@/components/ui/EmptyState';
import { copyBranchStock, createBranch, listBranches, updateBranch } from '@/services/branches';
import { SelectField } from '@/components/ui/SelectField';
import { showAlert } from '@/utils/alert';
import { colors, spacing, typography } from '@/constants/theme';

export default function AdminBranchesScreen() {
  const { brand, isBrandAdmin, limits, canWrite, refreshBrand, loading: brandLoading } = useBrand();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [copyFromName, setCopyFromName] = useState('Empezar en 0');
  const [copyTarget, setCopyTarget] = useState<Branch | null>(null);
  const [copySourceName, setCopySourceName] = useState('');

  const max = limits.maxBranches;
  const atLimit = max != null && branches.length >= max;

  const load = useCallback(async () => {
    if (!brand?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setBranches(await listBranches(brand.id));
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudieron cargar las sucursales');
    } finally {
      setLoading(false);
    }
  }, [brand?.id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  function openCreate() {
    setCreating(true);
    setEditingId(null);
    setName('');
    setAddress('');
    setPhone('');
    setCopyFromName('Empezar en 0');
    setCopyTarget(null);
  }

  function openEdit(branch: Branch) {
    setCreating(false);
    setEditingId(branch.id);
    setName(branch.name);
    setAddress(branch.address || '');
    setPhone(branch.phone || '');
  }

  function closeForm() {
    setCreating(false);
    setEditingId(null);
    setName('');
    setAddress('');
    setPhone('');
  }

  async function handleSubmit() {
    if (!brand || !canWrite) return;
    setSaving(true);
    try {
      if (creating) {
        const source = branches.find((b) => `Copiar stock de ${b.name}` === copyFromName);
        await createBranch({
          name,
          address: address.trim() || undefined,
          phone: phone.trim() || undefined,
          copyStockFromBranchId: source?.id || null,
        });
      } else if (editingId) {
        await updateBranch(editingId, {
          name,
          address: address.trim() || null,
          phone: phone.trim() || null,
        });
      }
      closeForm();
      await load();
      await refreshBrand();
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  }

  if (brandLoading || loading) return <LoadingScreen />;
  if (!isBrandAdmin) return <Redirect href="/(tabs)/profile" />;
  if (!brand) return <Redirect href="/(tabs)" />;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.lead}>
        Locales de {brand.name}
        {max != null ? ` · hasta ${max} en tu plan` : ' · sin tope de plan'}
      </Text>
      <Button
        title="Nueva sucursal"
        disabled={!canWrite || atLimit}
        onPress={openCreate}
      />
      {creating || editingId ? (
        <Card style={styles.card}>
          <Input label="Nombre" value={name} onChangeText={setName} />
          <Input label="Dirección" value={address} onChangeText={setAddress} />
          <Input label="Teléfono" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          {creating && branches.length > 0 ? (
            <SelectField
              label="Stock inicial"
              value={copyFromName}
              options={['Empezar en 0', ...branches.map((b) => `Copiar stock de ${b.name}`)]}
              onChange={setCopyFromName}
            />
          ) : null}
          <Button title="Guardar" onPress={() => void handleSubmit()} loading={saving} />
          <Button title="Cancelar" variant="outline" onPress={closeForm} style={{ marginTop: spacing.sm }} />
        </Card>
      ) : null}
      {copyTarget ? (
        <Card style={styles.card}>
          <Text style={styles.name}>Copiar stock a {copyTarget.name}</Text>
          <Text style={styles.meta}>El stock de origen no se descuenta.</Text>
          <SelectField
            label="Copiar desde"
            value={copySourceName}
            options={branches.filter((b) => b.id !== copyTarget.id).map((b) => b.name)}
            onChange={setCopySourceName}
          />
          <Button
            title="Copiar"
            loading={saving}
            onPress={() => {
              const source = branches.find((b) => b.name === copySourceName);
              if (!source || !brand) return;
              setSaving(true);
              void copyBranchStock(source.id, copyTarget.id, brand.id)
                .then(() => {
                  setCopyTarget(null);
                  showAlert('Listo', 'Stock copiado. Cada sucursal queda separada.');
                })
                .catch((err) => {
                  showAlert('Error', err instanceof Error ? err.message : 'No se pudo copiar');
                })
                .finally(() => setSaving(false));
            }}
          />
          <Button title="Cancelar" variant="outline" onPress={() => setCopyTarget(null)} />
        </Card>
      ) : null}
      {branches.map((branch) => (
        <Card key={branch.id} style={styles.card}>
          <Text style={styles.name}>
            {branch.name}
            {branch.isDefault ? ' · Principal' : ''}
          </Text>
          {branch.address ? <Text style={styles.meta}>{branch.address}</Text> : null}
          {branch.phone ? <Text style={styles.meta}>{branch.phone}</Text> : null}
          <View style={styles.actions}>
            <Button title="Editar" size="sm" variant="outline" onPress={() => openEdit(branch)} />
            {branches.length > 1 ? (
              <Button
                title="Copiar stock"
                size="sm"
                variant="outline"
                onPress={() => {
                  setCopyTarget(branch);
                  setCopySourceName(branches.find((b) => b.id !== branch.id)?.name || '');
                  setCreating(false);
                  setEditingId(null);
                }}
              />
            ) : null}
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.sm },
  lead: { ...typography.body, color: colors.textSecondary },
  card: { marginTop: spacing.sm },
  name: { ...typography.h3, fontFamily: 'Inter_600SemiBold', color: colors.text },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  actions: { marginTop: spacing.sm, alignSelf: 'flex-start' },
});
