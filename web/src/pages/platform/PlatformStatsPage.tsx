import { useEffect, useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type { Brand } from '@advance-coat/shared';
import { formatCurrency, normalizePlanId, PLAN_DEFINITIONS } from '@advance-coat/shared';
import { listBrands } from '../../services/brands';
import {
  fetchPublicPlansConfig,
  listPlatformCheckoutLeads,
  type PlatformCheckoutLead,
} from '../../services/billing';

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

export function PlatformStatsPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [leads, setLeads] = useState<PlatformCheckoutLead[]>([]);
  const [prices, setPrices] = useState({ pro: 25000, enterprise: 65000 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    void Promise.all([
      listBrands(),
      listPlatformCheckoutLeads(),
      fetchPublicPlansConfig().catch(() => null),
    ])
      .then(([brandList, leadList, cfg]) => {
        setBrands(brandList);
        setLeads(leadList);
        if (cfg) setPrices(cfg.prices);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudieron cargar las estadísticas'))
      .finally(() => setLoading(false));
  }, []);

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
    const brandsLast30 = brands.filter((b) => b.createdAt && b.createdAt >= since30).length;
    const trialsEnding14 = brands.filter((b) => {
      if (b.status !== 'trial' || !b.trialEndsAt) return false;
      const end = b.trialEndsAt.getTime();
      const now = Date.now();
      return end >= now && end <= now + 14 * 86400000;
    }).length;

    const abandoned = leads.filter((l) => l.status === 'abandoned' || l.status === 'pending_payment');
    const converted = leads.filter((l) => l.status === 'converted');
    const leadsLast30 = leads.filter((l) => {
      const d = parseIso(l.createdAt);
      return d && d >= since30;
    });
    const abandonedLast30 = leadsLast30.filter(
      (l) => l.status === 'abandoned' || l.status === 'pending_payment'
    ).length;
    const convertedLast30 = leadsLast30.filter((l) => l.status === 'converted').length;
    const startedLast30 = leadsLast30.length;
    const conversion =
      startedLast30 > 0 ? Math.round((convertedLast30 / startedLast30) * 1000) / 10 : 0;

    const leadByPlan: Record<string, number> = {};
    for (const l of abandoned) {
      const p = l.planId || 'pro';
      leadByPlan[p] = (leadByPlan[p] || 0) + 1;
    }

    return {
      byStatus,
      byPlan,
      mrr,
      brandsLast30,
      trialsEnding14,
      abandonedCount: abandoned.length,
      convertedCount: converted.length,
      startedLast30,
      abandonedLast30,
      convertedLast30,
      conversion,
      leadByPlan,
      activePaid: brands.filter(
        (b) =>
          b.status === 'active' &&
          (normalizePlanId(b.planId) === 'pro' || normalizePlanId(b.planId) === 'enterprise') &&
          !b.billingExempt
      ).length,
      custom: brands.filter((b) => b.billingExempt || b.customAccess).length,
    };
  }, [brands, leads, prices]);

  if (loading) return <p className="muted">Cargando estadísticas…</p>;

  return (
    <div>
      <div className="admin-hero card" style={{ marginBottom: 20 }}>
        <div className="admin-hero-icon">
          <BarChart3 size={28} />
        </div>
        <div>
          <h2>Estadísticas</h2>
          <p>Marcas, suscripciones y embudo de checkout de Control+.</p>
        </div>
      </div>

      {error ? <p className="error-text">{error}</p> : null}

      <div
        className="card"
        style={{
          marginBottom: 16,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: 12,
        }}
      >
        <Stat label="Marcas" value={String(brands.length)} />
        <Stat label="Pagos activos" value={String(stats.activePaid)} />
        <Stat label="Personalizados" value={String(stats.custom)} />
        <Stat label="MRR estimado" value={formatCurrency(stats.mrr)} />
        <Stat label="Altas 30 días" value={String(stats.brandsLast30)} />
        <Stat label="Trials por vencer (14d)" value={String(stats.trialsEnding14)} />
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: 16,
          marginBottom: 16,
        }}
      >
        <div className="card">
          <h3 className="card-title">Por estado</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {Object.entries(stats.byStatus).map(([k, v]) => (
              <li key={k}>
                <strong>{v}</strong> · {k}
              </li>
            ))}
            {Object.keys(stats.byStatus).length === 0 ? <li className="muted">Sin datos</li> : null}
          </ul>
        </div>
        <div className="card">
          <h3 className="card-title">Por plan</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {Object.entries(stats.byPlan).map(([k, v]) => (
              <li key={k}>
                <strong>{v}</strong> · {PLAN_DEFINITIONS[normalizePlanId(k)]?.name || k}
              </li>
            ))}
            {Object.keys(stats.byPlan).length === 0 ? <li className="muted">Sin datos</li> : null}
          </ul>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 className="card-title">Embudo de compra (clientes Control+)</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Personas que empezaron Pro/Empresa. No incluye clientes de las marcas.
        </p>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: 12,
          }}
        >
          <Stat label="Leads totales" value={String(leads.length)} />
          <Stat label="Sin terminar" value={String(stats.abandonedCount)} />
          <Stat label="Convertidos" value={String(stats.convertedCount)} />
          <Stat label="Inicios 30 días" value={String(stats.startedLast30)} />
          <Stat label="Abandonos 30 días" value={String(stats.abandonedLast30)} />
          <Stat label="Pagos 30 días" value={String(stats.convertedLast30)} />
          <Stat label="Conversión 30 días" value={`${stats.conversion}%`} />
        </div>
        {Object.keys(stats.leadByPlan).length > 0 ? (
          <p className="muted" style={{ marginBottom: 0, marginTop: 12 }}>
            Sin terminar por plan:{' '}
            {Object.entries(stats.leadByPlan)
              .map(([p, n]) => `${PLAN_DEFINITIONS[normalizePlanId(p)]?.name || p}: ${n}`)
              .join(' · ')}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="muted">{label}</div>
      <strong style={{ fontSize: '1.15rem' }}>{value}</strong>
    </div>
  );
}
