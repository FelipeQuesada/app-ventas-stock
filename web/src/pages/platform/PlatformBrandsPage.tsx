import { useEffect, useMemo, useState } from 'react';
import { Building2, LogIn } from 'lucide-react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import type { Brand, PlanId, BrandStatus } from '@advance-coat/shared';
import {
  PLAN_CATALOG_PRICES_ARS,
  PLAN_DEFINITIONS,
  formatCurrency,
  normalizePlanId,
} from '@advance-coat/shared';
import { listBrands } from '../../services/brands';
import { useAuth } from '../../context/AuthContext';
import { useBrand } from '../../context/BrandContext';
import { useNavigate } from 'react-router-dom';
import { PlatformPillSelect } from '../../components/PlatformPillSelect';
import { app } from '../../lib/firebase';
import {
  adminSetBrandBilling,
  fetchPublicPlansConfig,
  updatePlatformPrices,
} from '../../services/billing';

const PLAN_OPTIONS = Object.values(PLAN_DEFINITIONS)
  .filter((p) => p.id !== 'trial')
  .map((p) => ({
    value: p.id,
    label: p.name,
    tone: `plan-${p.id}`,
  }));

const STATUS_OPTIONS: { value: BrandStatus; label: string; tone: string }[] = [
  { value: 'active', label: 'Activa', tone: 'status-active' },
  { value: 'trial', label: 'Prueba', tone: 'status-trial' },
  { value: 'read_only', label: 'Solo lectura', tone: 'status-suspended' },
  { value: 'past_due', label: 'Pago pendiente', tone: 'status-suspended' },
  { value: 'inactive', label: 'Inactiva', tone: 'status-suspended' },
  { value: 'suspended', label: 'Suspendida', tone: 'status-suspended' },
];

export function PlatformBrandsPage() {
  const { profile } = useAuth();
  const { enterBrand } = useBrand();
  const navigate = useNavigate();
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [migrateMsg, setMigrateMsg] = useState('');
  const [pricePro, setPricePro] = useState(PLAN_CATALOG_PRICES_ARS.pro);
  const [priceEnterprise, setPriceEnterprise] = useState(PLAN_CATALOG_PRICES_ARS.enterprise);
  const [savingPrices, setSavingPrices] = useState(false);

  const stats = useMemo(() => {
    const total = brands.length;
    const trial = brands.filter((b) => b.status === 'trial').length;
    const activePaid = brands.filter(
      (b) =>
        (normalizePlanId(b.planId) === 'pro' || normalizePlanId(b.planId) === 'enterprise') &&
        b.status === 'active'
    ).length;
    const readOnly = brands.filter((b) => b.status === 'read_only').length;
    const custom = brands.filter((b) => b.billingExempt || b.customAccess || normalizePlanId(b.planId) === 'custom').length;
    const mrr =
      brands.reduce((sum, b) => {
        if (b.status !== 'active' || b.billingExempt) return sum;
        const id = normalizePlanId(b.planId);
        if (id === 'pro') return sum + pricePro;
        if (id === 'enterprise') return sum + priceEnterprise;
        return sum;
      }, 0);
    return { total, trial, activePaid, readOnly, custom, mrr };
  }, [brands, pricePro, priceEnterprise]);

  async function load() {
    setLoading(true);
    setError('');
    try {
      setBrands(await listBrands());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    void fetchPublicPlansConfig()
      .then((cfg) => {
        setPricePro(cfg.prices.pro);
        setPriceEnterprise(cfg.prices.enterprise);
      })
      .catch(() => undefined);
  }, []);

  async function handlePlan(brandId: string, planId: PlanId) {
    setSavingId(brandId);
    try {
      await adminSetBrandBilling({
        brandId,
        planId,
        status: planId === 'starter' ? 'trial' : planId === 'custom' ? 'active' : 'active',
        billingExempt: planId === 'custom' ? true : undefined,
      });
      await load();
    } catch (err) {
      setError((err as Error).message);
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
      setError((err as Error).message);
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
      setError((err as Error).message);
    } finally {
      setSavingId(null);
    }
  }

  async function handleEnter(brandId: string) {
    await enterBrand(brandId);
    navigate('/app');
  }

  async function handleSavePrices() {
    setSavingPrices(true);
    setError('');
    try {
      await updatePlatformPrices({ pro: pricePro, enterprise: priceEnterprise });
      setMigrateMsg(`Precios guardados: Pro ${formatCurrency(pricePro)} · Empresa ${formatCurrency(priceEnterprise)}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingPrices(false);
    }
  }

  async function handleSealAdvance() {
    setMigrating(true);
    setMigrateMsg('');
    setError('');
    try {
      const fns = getFunctions(app, 'southamerica-east1');
      const seal = httpsCallable(fns, 'sealAdvanceLegacyBrandIds');
      const res = await seal({ force: true });
      const data = res.data as { summary?: Record<string, number> };
      const parts = Object.entries(data.summary ?? {}).map(([k, v]) => `${k}: ${v}`);
      setMigrateMsg(parts.length ? `Sellado Advance — ${parts.join(' · ')}` : 'Sellado OK.');
    } catch (err) {
      setError((err as Error).message || 'No se pudo migrar Advance');
    } finally {
      setMigrating(false);
    }
  }

  return (
    <div>
      <div className="admin-hero card" style={{ marginBottom: 20 }}>
        <div className="admin-hero-icon">
          <Building2 size={28} />
        </div>
        <div>
          <h2>Marcas Control+</h2>
          <p>
            Hola {profile?.name?.split(' ')[0] ?? 'Admin'}. Suscripciones, precios y accesos
            personalizados.
          </p>
        </div>
      </div>

      <div
        className="card"
        style={{
          marginBottom: 16,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
          gap: 12,
        }}
      >
        <div>
          <div className="muted">Comercios</div>
          <strong>{stats.total}</strong>
        </div>
        <div>
          <div className="muted">En prueba</div>
          <strong>{stats.trial}</strong>
        </div>
        <div>
          <div className="muted">Pagos activos</div>
          <strong>{stats.activePaid}</strong>
        </div>
        <div>
          <div className="muted">Solo lectura</div>
          <strong>{stats.readOnly}</strong>
        </div>
        <div>
          <div className="muted">Personalizados</div>
          <strong>{stats.custom}</strong>
        </div>
        <div>
          <div className="muted">MRR estimado</div>
          <strong>{formatCurrency(stats.mrr)}</strong>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 className="card-title">Precios públicos (ARS / mes)</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          El checkout de Mercado Pago usa estos valores del servidor, no los del cliente.
        </p>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="pricePro">Pro</label>
            <input
              id="pricePro"
              type="number"
              min={1}
              value={pricePro}
              onChange={(e) => setPricePro(Number(e.target.value))}
            />
          </div>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="priceEnterprise">Empresa</label>
            <input
              id="priceEnterprise"
              type="number"
              min={1}
              value={priceEnterprise}
              onChange={(e) => setPriceEnterprise(Number(e.target.value))}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={savingPrices}
            onClick={() => void handleSavePrices()}
          >
            {savingPrices ? 'Guardando…' : 'Guardar precios'}
          </button>
        </div>
      </div>

      <div className="row" style={{ gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-ghost" onClick={() => void load()}>
          Recargar
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={migrating}
          onClick={() => void handleSealAdvance()}
        >
          {migrating ? 'Migrando Advance…' : 'Reparar datos Advance'}
        </button>
      </div>

      {migrateMsg && <p className="muted">{migrateMsg}</p>}
      {error && <p className="error-text">{error}</p>}
      {loading ? (
        <p className="muted">Cargando marcas…</p>
      ) : brands.length === 0 ? (
        <div className="card">
          <p>No hay marcas todavía. Esperá un registro nuevo.</p>
        </div>
      ) : (
        <div className="platform-brands-list">
          {brands.map((b) => (
            <article
              key={b.id}
              className={`card platform-brand-card${savingId === b.id ? ' is-saving' : ''}`}
            >
              <div className="platform-brand-card-top">
                <div className="platform-brand-cell">
                  <span className="platform-brand-avatar" aria-hidden>
                    {b.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="platform-brand-card-title">
                    <strong>{b.name}</strong>
                    <div className="muted platform-brand-meta">{b.slug}</div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleEnter(b.id)}
                >
                  <LogIn size={14} /> Entrar
                </button>
              </div>

              <div className="platform-brand-card-controls">
                <div className="platform-brand-field">
                  <span className="platform-brand-field-label">Plan</span>
                  <PlatformPillSelect
                    value={normalizePlanId(b.planId)}
                    options={PLAN_OPTIONS}
                    disabled={savingId === b.id}
                    ariaLabel={`Plan de ${b.name}`}
                    toneClass={`plan-${normalizePlanId(b.planId)}`}
                    onChange={(planId) => void handlePlan(b.id, planId as PlanId)}
                  />
                </div>
                <div className="platform-brand-field">
                  <span className="platform-brand-field-label">Estado</span>
                  <PlatformPillSelect
                    value={b.status}
                    options={STATUS_OPTIONS}
                    disabled={savingId === b.id}
                    ariaLabel={`Estado de ${b.name}`}
                    toneClass={`status-${b.status}`}
                    onChange={(status) => void handleStatus(b.id, status as BrandStatus)}
                  />
                </div>
              </div>

              <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <label className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(b.billingExempt || b.customAccess)}
                    disabled={savingId === b.id}
                    onChange={(e) => void toggleCustom(b.id, e.target.checked)}
                  />
                  Acceso personalizado (no aplica precios públicos)
                </label>
              </div>

              <div className="platform-contact" style={{ marginTop: 8 }}>
                <span className="platform-contact-email">{b.email || '—'}</span>
                {b.phone ? <span className="muted">{b.phone}</span> : null}
                {b.trialEndsAt ? (
                  <span className="muted">
                    Trial: {b.trialEndsAt.toLocaleDateString('es-AR')}
                  </span>
                ) : null}
                {b.currentPeriodEnd ? (
                  <span className="muted">
                    Período: {b.currentPeriodEnd.toLocaleDateString('es-AR')}
                  </span>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
