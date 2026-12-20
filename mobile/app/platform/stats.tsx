import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { Brand } from '@advance-coat/shared';
import { normalizePlanId, PLAN_DEFINITIONS } from '@advance-coat/shared';
import { PlatformNav } from '@/components/PlatformNav';
import { Card } from '@/components/ui/Card';
import { LoadingScreen } from '@/components/ui/EmptyState';
import { listBrands } from '@/services/brands';
import {
  fetchPublicPlansConfig,
  listPlatformCheckoutLeads,
  type PlatformCheckoutLead,
} from '@/services/billing';
import { formatCurrency } from '@/utils/format';
import { showAlert } from '@/utils/alert';
import { colors, spacing, typography } from '@/constants/theme';

function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

function parseIso(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export default function PlatformStatsScreen() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [leads, setLeads] = useState<PlatformCheckoutLead[]>([]);
  const [prices, setPrices] = useState({ pro: 25000, enterprise: 65000 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [brandList, leadList, cfg] = await Promise.all([
        listBrands(),
        listPlatformCheckoutLeads(),
        fetchPublicPlansConfig().catch(() => null),
      ]);
      setBrands(brandList);
      setLeads(leadList);
      if (cfg) setPrices(cfg.prices);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudieron cargar las estadísticas');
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
    const byStatus: Record<string, number> = {};
    const byPlan: Record<string, number> = {};
    for (const b of brands) {
      byStatus[b.status] = (byStatus[b.status] || 0) + 1;
      const plan = normalizePlanId(b.planId);
      byPlan[plan] = (byPlan[plan] || 0) + 1;
    }
    const mrr = brands.reduce((sum, b) => {
      if (b.status !== 'active' || b.billingExempt) return sum;
      const id = normalizePlanId(b.planId);
      if (id === 'pro') return sum + prices.pro;
      if (id === 'enterprise') return sum + prices.enterprise;
      return sum;
    }, 0);
    const since30 = daysAgo(30);
    const leadsLast30 = leads.filter((l) => {
      const d = parseIso(l.createdAt);
      return d && d >= since30;
    });
    const convertedLast30 = leadsLast30.filter((l) => l.status === 'converted').length;
    return {
      byStatus,
      byPlan,
      mrr,
      brandsLast30: brands.filter((b) => b.createdAt && b.createdAt >= since30).length,
      trialsEnding14: brands.filter((b) => {
        if (b.status !== 'trial' || !b.trialEndsAt) return false;
        const end = b.trialEndsAt.getTime();
        const now = Date.now();
        return end >= now && end <= now + 14 * 86400000;
      }).length,
      abandonedCount: leads.filter((l) => l.status === 'abandoned' || l.status === 'pending_payment').length,
      convertedCount: leads.filter((l) => l.status === 'converted').length,
      startedLast30: leadsLast30.length,
      convertedLast30,
      conversion: leadsLast30.length > 0 ? Math.round((convertedLast30 / leadsLast30.length) * 1000) / 10 : 0,
    };
  }, [brands, leads, prices]);

  if (loading) return <LoadingScreen />;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <PlatformNav />
      <Card style={styles.card}>
        <Text style={styles.title}>Resumen</Text>
        <Row label="Marcas" value={String(brands.length)} />
        <Row label="Ingreso" value={formatCurrency(stats.mrr)} />
        <Row label="Altas 30 días" value={String(stats.brandsLast30)} />
        <Row label="Trials por vencer (14 días)" value={String(stats.trialsEnding14)} />
      </Card>
      <Card style={styles.card}>
        <Text style={styles.title}>Por estado</Text>
        {Object.entries(stats.byStatus).map(([key, value]) => (
          <Row key={key} label={key} value={String(value)} />
        ))}
      </Card>
      <Card style={styles.card}>
        <Text style={styles.title}>Por plan</Text>
        {Object.entries(stats.byPlan).map(([key, value]) => (
          <Row key={key} label={PLAN_DEFINITIONS[normalizePlanId(key)]?.name || key} value={String(value)} />
        ))}
      </Card>
      <Card style={styles.card}>
        <Text style={styles.title}>Embudo de compra</Text>
        <Row label="Leads" value={String(leads.length)} />
        <Row label="Sin terminar" value={String(stats.abandonedCount)} />
        <Row label="Convertidos" value={String(stats.convertedCount)} />
        <Row label="Inicios 30 días" value={String(stats.startedLast30)} />
        <Row label="Pagos 30 días" value={String(stats.convertedLast30)} />
        <Row label="Conversión 30 días" value={`${stats.conversion}%`} />
      </Card>
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  card: { marginTop: spacing.sm },
  title: { ...typography.h3, fontFamily: 'Inter_600SemiBold', color: colors.text, marginBottom: spacing.sm },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  label: { ...typography.body, color: colors.textSecondary, flex: 1 },
  value: { ...typography.body, fontFamily: 'Inter_600SemiBold', color: colors.text },
});
