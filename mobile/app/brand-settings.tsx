import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Switch,
} from 'react-native';
import { Redirect, Stack } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import {
  ADVANCE_PAYMENT_METHODS,
  DEFAULT_BRAND_ID,
  PLAN_DEFINITIONS,
  STANDARD_PAYMENT_METHODS,
  TELEGRAM_BOT_USERNAME,
  getPaymentMethodsForBrand,
  slugifyPaymentMethodId,
  type PaymentMethodOption,
} from '@advance-coat/shared';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { LoadingScreen } from '@/components/ui/EmptyState';
import {
  updateBrand,
  ensureBrandInviteCode,
  regenerateBrandInviteCode,
} from '@/services/brands';
import { showAlert } from '@/utils/alert';
import { colors, radius, spacing, typography } from '@/constants/theme';

const COLOR_PRESETS = ['#2E6B8E', '#1E293B', '#0F766E', '#B45309', '#BE123C', '#7C3AED'] as const;

function normalizeHexColor(value: string): string | null {
  const raw = value.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(raw)) return raw.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toUpperCase();
  }
  return null;
}

export default function BrandSettingsScreen() {
  const { user } = useAuth();
  const { brand, isBrandAdmin, limits, refreshBrand } = useBrand();
  const [name, setName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [phone, setPhone] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1E293B');
  const [secondaryColor, setSecondaryColor] = useState('#94A3B8');
  const [inviteCode, setInviteCode] = useState('');
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodOption[]>([]);
  const [newPaymentLabel, setNewPaymentLabel] = useState('');
  const [newPaymentAlias, setNewPaymentAlias] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [telegramEnabled, setTelegramEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!brand) return;
    setName(brand.name ?? '');
    setWhatsapp(brand.whatsapp ?? brand.phone ?? '');
    setPhone(brand.phone ?? '');
    setPrimaryColor(
      brand.primaryColor || (brand.id === DEFAULT_BRAND_ID ? '#2E6B8E' : '#1E293B')
    );
    setSecondaryColor(
      brand.secondaryColor || (brand.id === DEFAULT_BRAND_ID ? '#84B1CE' : '#94A3B8')
    );
    setInviteCode(brand.inviteCode ?? '');
    setPaymentMethods(
      getPaymentMethodsForBrand({
        brandId: brand.id,
        planId: brand.planId,
        enabledMethodIds: brand.paymentMethodIds,
        customMethods: brand.paymentMethods,
      })
    );
    setTelegramChatId(brand.telegramChatId ?? '');
    setTelegramEnabled(brand.telegramEnabled !== false);
  }, [
    brand?.id,
    brand?.name,
    brand?.whatsapp,
    brand?.phone,
    brand?.primaryColor,
    brand?.secondaryColor,
    brand?.inviteCode,
    brand?.paymentMethodIds,
    brand?.paymentMethods,
    brand?.telegramChatId,
    brand?.telegramEnabled,
  ]);

  useEffect(() => {
    if (!brand?.id || brand.inviteCode) return;
    let cancelled = false;
    void ensureBrandInviteCode(brand.id)
      .then(async (code) => {
        if (cancelled) return;
        setInviteCode(code);
        await refreshBrand();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [brand?.id, brand?.inviteCode, refreshBrand]);

  if (!isBrandAdmin) return <Redirect href="/(tabs)/profile" />;
  if (!brand) return <LoadingScreen />;

  const isAdvance = brand.id === DEFAULT_BRAND_ID;
  const plan = PLAN_DEFINITIONS[brand.planId] ?? PLAN_DEFINITIONS.starter;
  const canConfigurePayments = isAdvance || limits.multiPayment;
  const canConfigureTelegram = limits.telegram;

  const handleAddPaymentMethod = () => {
    const label = newPaymentLabel.trim();
    if (!label) {
      showAlert('Error', 'Ingresá un nombre para la forma de pago');
      return;
    }
    const value = slugifyPaymentMethodId(
      label,
      paymentMethods.map((m) => m.value)
    );
    const alias = newPaymentAlias.trim();
    const item: PaymentMethodOption = alias
      ? { value, label, icon: 'account-balance', alias }
      : { value, label, icon: 'account-balance' };
    setPaymentMethods((prev) => [...prev, item]);
    setNewPaymentLabel('');
    setNewPaymentAlias('');
  };

  const handleRemovePaymentMethod = (value: string) => {
    if (paymentMethods.length <= 1) {
      showAlert('Atención', 'Tiene que quedar al menos una forma de pago activa');
      return;
    }
    setPaymentMethods((prev) => prev.filter((m) => m.value !== value));
  };

  const handleRestoreDefaultPayments = () => {
    setPaymentMethods(isAdvance ? [...ADVANCE_PAYMENT_METHODS] : [...STANDARD_PAYMENT_METHODS]);
  };

  const handleSaveBrand = async () => {
    if (!brand || !name.trim()) {
      showAlert('Error', 'El nombre de la marca es obligatorio');
      return;
    }
    const primary = normalizeHexColor(primaryColor);
    const secondary = normalizeHexColor(secondaryColor);
    if (!primary || !secondary) {
      showAlert('Error', 'Elegí dos colores válidos (formato #RRGGBB)');
      return;
    }
    setSaving(true);
    try {
      await updateBrand(brand.id, {
        name: name.trim(),
        whatsapp: whatsapp.trim() || null,
        phone: phone.trim() || null,
        primaryColor: primary,
        secondaryColor: secondary,
      });
      await refreshBrand();
      showAlert('Listo', 'Marca actualizada');
    } catch (error) {
      showAlert('Error', error instanceof Error ? error.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePayments = async () => {
    if (!brand || paymentMethods.length === 0) return;
    setSaving(true);
    try {
      await updateBrand(brand.id, {
        paymentMethods,
        paymentMethodIds: paymentMethods.map((m) => m.value),
      });
      await refreshBrand();
      showAlert('Listo', 'Formas de pago guardadas');
    } catch (error) {
      showAlert('Error', error instanceof Error ? error.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTelegram = async () => {
    if (!brand) return;
    setSaving(true);
    try {
      const chat = telegramChatId.trim();
      await updateBrand(brand.id, {
        telegramChatId: chat || null,
        telegramEnabled,
      });
      await refreshBrand();
      showAlert(
        'Listo',
        isAdvance
          ? 'Preferencia de Telegram guardada'
          : chat
            ? 'Telegram conectado'
            : 'Guardado sin chat: no se enviarán avisos'
      );
    } catch (error) {
      showAlert('Error', error instanceof Error ? error.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteCode) return;
    await Clipboard.setStringAsync(inviteCode);
    showAlert('Copiado', 'Código listo para compartir');
  };

  const handleRegenerateInvite = async () => {
    if (!brand) return;
    setSaving(true);
    try {
      const code = await regenerateBrandInviteCode(brand.id);
      setInviteCode(code);
      await refreshBrand();
      showAlert('Listo', 'Código regenerado');
    } catch (error) {
      showAlert('Error', error instanceof Error ? error.message : 'No se pudo regenerar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Ajustes de marca' }} />
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <Card style={styles.card}>
          <Text style={styles.title}>Tu marca</Text>
          <Text style={styles.meta}>
            Plan: {plan.name} · Estado: {brand.status}
          </Text>
          <Input label="Nombre" value={name} onChangeText={setName} />
          <Input
            label="WhatsApp de la marca"
            value={whatsapp}
            onChangeText={setWhatsapp}
            placeholder="11 5771 5316"
            keyboardType="phone-pad"
          />
          <Text style={styles.hint}>Se usa al compartir cierres y en presupuestos.</Text>
          <Input
            label="Teléfono (opcional)"
            value={phone}
            onChangeText={setPhone}
            placeholder="Si es distinto al WhatsApp"
            keyboardType="phone-pad"
          />

          <Text style={styles.sectionLabel}>Colores del presupuesto</Text>
          <Text style={styles.hint}>
            Se usan en el encabezado, tabla y pie del PDF. Formato #RRGGBB.
          </Text>
          <View style={styles.colorPreviewRow}>
            <View
              style={[
                styles.colorPreviewHalf,
                { backgroundColor: normalizeHexColor(primaryColor) || '#1E293B' },
              ]}
            />
            <View
              style={[
                styles.colorPreviewHalf,
                { backgroundColor: normalizeHexColor(secondaryColor) || '#94A3B8' },
              ]}
            />
          </View>
          <Input
            label="Color principal"
            value={primaryColor}
            onChangeText={setPrimaryColor}
            placeholder="#1E293B"
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <View style={styles.presetRow}>
            {COLOR_PRESETS.map((hex) => (
              <Pressable
                key={`p-${hex}`}
                onPress={() => setPrimaryColor(hex)}
                style={[
                  styles.presetSwatch,
                  { backgroundColor: hex },
                  normalizeHexColor(primaryColor) === hex ? styles.presetSwatchActive : null,
                ]}
                accessibilityLabel={`Principal ${hex}`}
              />
            ))}
          </View>
          <Input
            label="Color secundario"
            value={secondaryColor}
            onChangeText={setSecondaryColor}
            placeholder="#94A3B8"
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <View style={styles.presetRow}>
            {COLOR_PRESETS.map((hex) => (
              <Pressable
                key={`s-${hex}`}
                onPress={() => setSecondaryColor(hex)}
                style={[
                  styles.presetSwatch,
                  { backgroundColor: hex },
                  normalizeHexColor(secondaryColor) === hex ? styles.presetSwatchActive : null,
                ]}
                accessibilityLabel={`Secundario ${hex}`}
              />
            ))}
          </View>

          <Button title="Guardar marca" onPress={() => void handleSaveBrand()} loading={saving} />
        </Card>

        {canConfigurePayments ? (
          <Card style={styles.card}>
            <Text style={styles.title}>Formas de pago</Text>
            <Text style={styles.hint}>
              Agregá o quitá las formas de pago que aparecen al cobrar.
            </Text>
            {paymentMethods.map((pm) => (
              <View key={pm.value} style={styles.checkRow}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={styles.checkLabel}>{pm.label}</Text>
                  {pm.alias ? <Text style={styles.hint}>Alias: {pm.alias}</Text> : null}
                </View>
                <Pressable
                  onPress={() => handleRemovePaymentMethod(pm.value)}
                  disabled={saving || paymentMethods.length <= 1}
                  style={{ paddingHorizontal: 8, paddingVertical: 4 }}
                >
                  <Text
                    style={{
                      color: paymentMethods.length <= 1 ? colors.textSecondary : '#dc2626',
                      fontWeight: '600',
                    }}
                  >
                    Quitar
                  </Text>
                </Pressable>
              </View>
            ))}
            <Input
              label="Nueva forma de pago"
              value={newPaymentLabel}
              onChangeText={setNewPaymentLabel}
              placeholder="Ej: Transferencia Joaco, Cuenta DNI…"
            />
            <Input
              label="Alias / CBU (opcional)"
              value={newPaymentAlias}
              onChangeText={setNewPaymentAlias}
              placeholder="Ej: advance.mp"
            />
            <Button
              title="Agregar a la lista"
              variant="outline"
              size="sm"
              onPress={handleAddPaymentMethod}
              disabled={saving}
            />
            <Button
              title="Guardar formas de pago"
              onPress={() => void handleSavePayments()}
              loading={saving}
            />
            <Button
              title="Restaurar predeterminados"
              variant="outline"
              size="sm"
              onPress={handleRestoreDefaultPayments}
              disabled={saving}
            />
          </Card>
        ) : null}

        {canConfigureTelegram ? (
          <Card style={styles.card}>
            <Text style={styles.title}>Avisos por Telegram</Text>
            {isAdvance ? (
              <Text style={styles.hint}>
                Advance ya tiene el grupo conectado. Acá solo pausás o reactivás avisos de ventas y
                cierres.
              </Text>
            ) : (
              <>
                <Text style={styles.body}>
                  Control+ puede mandar un mensaje a un grupo de Telegram de tu negocio cuando hay
                  una venta o un cierre de caja.
                </Text>
                <Text style={styles.hint}>Seguí estos pasos una sola vez:</Text>
                <Text style={styles.step}>
                  1. Creá un grupo en Telegram (ej. “Avisos del local”) y sumá a tu equipo.
                </Text>
                <Text style={styles.step}>
                  {TELEGRAM_BOT_USERNAME
                    ? `2. Agregá al grupo el bot @${TELEGRAM_BOT_USERNAME} (avisos de Control+).`
                    : '2. Agregá al grupo el bot de avisos de Control+ (si no sabés el @, escribinos a controlmasempresa@gmail.com).'}
                </Text>
                <Text style={styles.step}>
                  3. Para el número del grupo: sumá @userinfobot o @RawDataBot un momento; te pasa
                  un ID tipo -100…. Después lo podés sacar.
                </Text>
                <Text style={styles.step}>
                  4. Pegalo abajo, dejá avisos activos y guardá.
                </Text>
              </>
            )}
            <View style={styles.checkRow}>
              <Text style={styles.checkLabel}>Enviar avisos de ventas y cierres</Text>
              <Switch
                value={telegramEnabled}
                disabled={saving}
                onValueChange={setTelegramEnabled}
              />
            </View>
            {!isAdvance ? (
              <Input
                label="Número del grupo (chat ID)"
                value={telegramChatId}
                onChangeText={setTelegramChatId}
                placeholder="Ej: -1001234567890"
              />
            ) : null}
            <Button
              title="Guardar Telegram"
              onPress={() => void handleSaveTelegram()}
              loading={saving}
            />
          </Card>
        ) : (
          <Card style={styles.card}>
            <Text style={styles.title}>Avisos por Telegram</Text>
            <Text style={styles.hint}>
              En Pro y Empresa podés recibir avisos en un grupo de Telegram. En Inicio no está
              incluido.
            </Text>
          </Card>
        )}

        <Card style={styles.card}>
          <Text style={styles.title}>Código para empleados</Text>
          <Text style={styles.hint}>
            Compartilo para que se registren en la app. Después los aprobás en Usuarios.
          </Text>
          <Text style={styles.inviteCode}>{inviteCode || '······'}</Text>
          <View style={styles.row}>
            <Button
              title="Copiar"
              onPress={() => void handleCopyInvite()}
              variant="outline"
              size="sm"
              disabled={!inviteCode || saving}
              style={{ flex: 1 }}
            />
            <Button
              title="Regenerar"
              onPress={() => void handleRegenerateInvite()}
              variant="outline"
              size="sm"
              disabled={saving || !user}
              style={{ flex: 1 }}
            />
          </View>
        </Card>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  card: { gap: spacing.sm },
  title: {
    ...typography.h3,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
  },
  meta: { ...typography.caption, color: colors.textSecondary },
  hint: { ...typography.caption, color: colors.textSecondary },
  body: { ...typography.body, color: colors.text, marginBottom: 4 },
  step: { ...typography.caption, color: colors.text, lineHeight: 20, marginBottom: 4 },
  sectionLabel: {
    ...typography.body,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
    marginTop: spacing.sm,
  },
  colorPreviewRow: {
    flexDirection: 'row',
    height: 36,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 4,
  },
  colorPreviewHalf: { flex: 1 },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.sm,
  },
  presetSwatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  presetSwatchActive: {
    borderColor: colors.text,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  checkLabel: { ...typography.body, color: colors.text, flex: 1, paddingRight: 8 },
  inviteCode: {
    fontSize: 28,
    letterSpacing: 4,
    fontWeight: '700',
    textAlign: 'center',
    color: colors.text,
    backgroundColor: '#eef2f7',
    borderRadius: radius.md,
    paddingVertical: spacing.md,
  },
  row: { flexDirection: 'row', gap: spacing.sm },
});
