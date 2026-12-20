import { useCallback, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  PLAN_DEFINITIONS,
  buildWhatsAppUrl,
  normalizePlanId,
  normalizeWhatsAppPhone,
} from '@advance-coat/shared';
import { PlatformNav } from '@/components/PlatformNav';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { EmptyState, LoadingScreen } from '@/components/ui/EmptyState';
import {
  getCallableErrorMessage,
  listPlatformCheckoutLeads,
  type PlatformCheckoutLead,
} from '@/services/billing';
import { showAlert } from '@/utils/alert';
import { colors, radius, spacing, typography } from '@/constants/theme';

type Filter = 'all' | 'open' | 'converted';

function statusLabel(status: string): string {
  if (status === 'converted') return 'Pagó';
  if (status === 'abandoned') return 'Compra cancelada';
  if (status === 'pending_payment') return 'Pago pendiente';
  return status;
}

function contactMessage(lead: PlatformCheckoutLead): string {
  const name = lead.ownerName?.trim() || '';
  const plan = PLAN_DEFINITIONS[normalizePlanId(lead.planId)]?.name || lead.planId || 'Control+';
  const hello = name ? `Hola ${name},` : 'Hola,';
  if (lead.status === 'converted') {
    return `${hello} te escribo de Control+. Vi que activaste el plan ${plan}${
      lead.brandName ? ` para ${lead.brandName}` : ''
    }. ¿Pudiste entrar bien o necesitás una mano?`;
  }
  return `${hello} te escribo de Control+. Vi que empezaste a contratar el plan ${plan}${
    lead.brandName ? ` para ${lead.brandName}` : ''
  } y el pago no se terminó. ¿Querés que te ayude a completarlo?`;
}

export default function PlatformClientsScreen() {
  const [leads, setLeads] = useState<PlatformCheckoutLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('open');
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setLeads(await listPlatformCheckoutLeads());
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudieron cargar los clientes'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return leads.filter((l) => {
      if (filter === 'open' && l.status === 'converted') return false;
      if (filter === 'converted' && l.status !== 'converted') return false;
      if (!query) return true;
      return (
        l.email.toLowerCase().includes(query) ||
        l.ownerName.toLowerCase().includes(query) ||
        l.brandName.toLowerCase().includes(query) ||
        (l.phone || '').includes(query)
      );
    });
  }, [leads, filter, q]);

  if (loading) return <LoadingScreen />;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <PlatformNav />
      <Input label="Buscar" value={q} onChangeText={setQ} placeholder="Email, nombre o marca" />
      <View style={styles.filters}>
        {([
          ['open', 'Sin terminar'],
          ['converted', 'Convertidos'],
          ['all', 'Todos'],
        ] as const).map(([id, label]) => (
          <Pressable
            key={id}
            onPress={() => setFilter(id)}
            style={[styles.chip, filter === id && styles.chipActive]}
          >
            <Text style={[styles.chipText, filter === id && styles.chipTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {filtered.length === 0 ? (
        <EmptyState icon="people" title="Sin clientes" subtitle="No hay resultados con ese filtro." />
      ) : (
        filtered.map((lead) => (
          <Card key={lead.id} style={styles.card}>
            <Text style={styles.name}>{lead.ownerName || 'Sin nombre'}</Text>
            <Text style={styles.meta}>{lead.email}</Text>
            <Text style={styles.meta}>
              {lead.brandName || 'Sin marca'} · {PLAN_DEFINITIONS[normalizePlanId(lead.planId)]?.name || lead.planId}
            </Text>
            <Text style={styles.meta}>{statusLabel(lead.status)}</Text>
            {normalizeWhatsAppPhone(lead.phone) ? (
              <Button
                title="WhatsApp"
                size="sm"
                onPress={() => void Linking.openURL(buildWhatsAppUrl(lead.phone, contactMessage(lead)))}
                style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}
              />
            ) : null}
          </Card>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { ...typography.caption, color: colors.text, fontFamily: 'Inter_600SemiBold' },
  chipTextActive: { color: colors.white },
  card: { marginTop: spacing.sm },
  name: { ...typography.h3, fontFamily: 'Inter_600SemiBold', color: colors.text },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
});
