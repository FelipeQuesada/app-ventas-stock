import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState, LoadingScreen } from '@/components/ui/EmptyState';
import { getSalesNeedingInvoice, markSaleInvoiceIssued } from '@/services/sales';
import { getSalePaymentLabel } from '@/constants/payments';
import type { Sale } from '@/types';
import { formatCurrency, formatShortDateTime } from '@/utils/format';
import { showAlert } from '@/utils/alert';
import { colors, spacing, typography } from '@/constants/theme';

export default function AdminInvoicesScreen() {
  const { user, profile } = useAuth();
  const { isBrandAdmin, brand, loading: brandLoading } = useBrand();
  const router = useRouter();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!brand) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setSales(await getSalesNeedingInvoice());
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudieron cargar las facturas');
    } finally {
      setLoading(false);
    }
  }, [brand]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  if (brandLoading) return <LoadingScreen />;
  if (!isBrandAdmin) return <Redirect href="/(tabs)/profile" />;
  if (!brand) return <Redirect href={profile?.role === 'super_admin' ? '/platform' : '/(tabs)'} />;
  if (loading) return <LoadingScreen />;

  async function handleMark(sale: Sale) {
    setMarkingId(sale.id);
    try {
      await markSaleInvoiceIssued(sale.id, { userId: user?.uid ?? '', userName: profile?.name });
      setSales((prev) => prev.filter((item) => item.id !== sale.id));
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo marcar');
    } finally {
      setMarkingId(null);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.lead}>
        {sales.length === 0
          ? 'No hay facturas pendientes'
          : `${sales.length} pendiente${sales.length === 1 ? '' : 's'}`}
      </Text>
      {sales.length === 0 ? (
        <EmptyState
          icon="receipt-long"
          title="Sin pendientes"
          subtitle="Cuando una venta se marque “Con factura”, aparece acá."
        />
      ) : (
        sales.map((sale) => (
          <Card key={sale.id} style={styles.card}>
            <Text style={styles.total}>{formatCurrency(sale.total)}</Text>
            <Text style={styles.meta}>{formatShortDateTime(sale.date)}</Text>
            <Text style={styles.meta}>{getSalePaymentLabel(sale)}</Text>
            <Text style={styles.meta}>
              Cliente: {sale.customer?.name || 'Sin nombre'}
              {sale.customer?.phone ? ` · ${sale.customer.phone}` : ''}
            </Text>
            {sale.customer?.cuit ? <Text style={styles.meta}>CUIT: {sale.customer.cuit}</Text> : null}
            <Text style={styles.meta}>Vendedor: {sale.createdByName || '—'}</Text>
            <Text style={styles.meta}>
              {sale.items.map((item) => `${item.productName} ×${item.quantity}`).join(', ')}
            </Text>
            <View style={styles.actions}>
              <Button title="Ver venta" size="sm" variant="outline" onPress={() => router.push(`/sale/${sale.id}`)} />
              <Button
                title="Marcar facturada"
                size="sm"
                loading={markingId === sale.id}
                onPress={() => void handleMark(sale)}
              />
            </View>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  lead: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.sm },
  card: { marginTop: spacing.sm },
  total: { ...typography.h3, fontFamily: 'Inter_700Bold', color: colors.text },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
});
