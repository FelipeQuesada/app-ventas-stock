import { useEffect, useMemo, useState } from 'react';
import { Building2, LogIn, Trash2 } from 'lucide-react';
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
import {
  adminCreateBrand,
  adminDeleteBrand,
  adminSetBrandBilling,
  fetchPublicPlansConfig,
  getCallableErrorMessage,
  updatePlatformPrices,
  verifyPlatformPricePin,
} from '../../services/billing';

const ADVANCE_BRAND_ID = 'advance-coat';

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
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState('');
  const [pricePro, setPricePro] = useState(PLAN_CATALOG_PRICES_ARS.pro);
  const [priceEnterprise, setPriceEnterprise] = useState(PLAN_CATALOG_PRICES_ARS.enterprise);
  const [savingPrices, setSavingPrices] = useState(false);
  const [pricePin, setPricePin] = useState('');
  const [pricesUnlocked, setPricesUnlocked] = useState(false);
  const [unlockingPrices, setUnlockingPrices] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newBrandName, setNewBrandName] = useState('');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPlanId, setNewPlanId] = useState<PlanId>('starter');
  const [newExempt, setNewExempt] = useState(false);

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
    setError('');
    try {
      await enterBrand(brandId);
      navigate('/app');
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudo entrar a esa marca'));
    }
  }

  async function handleUnlockPrices(e: React.FormEvent) {
    e.preventDefault();
    setUnlockingPrices(true);
    setError('');
    try {
      await verifyPlatformPricePin(pricePin);
      setPricesUnlocked(true);
    } catch (err) {
      setPricesUnlocked(false);
      setError(getCallableErrorMessage(err, 'No se pudo abrir el cambio de precios'));
    } finally {
      setUnlockingPrices(false);
    }
  }

  async function handleSavePrices() {
    setSavingPrices(true);
    setError('');
    try {
      await updatePlatformPrices({ pro: pricePro, enterprise: priceEnterprise, pin: pricePin });
      setInfoMsg(
        `Precios guardados: Pro ${formatCurrency(pricePro)} · Empresa ${formatCurrency(priceEnterprise)}`
      );
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudieron guardar los precios'));
    } finally {
      setSavingPrices(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError('');
    setInfoMsg('');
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
      setInfoMsg(`Marca creada: ${created.slug} · ${created.email}`);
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
      setError(getCallableErrorMessage(err, 'No se pudo crear la marca'));
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(brand: Brand) {
    if (brand.id === ADVANCE_BRAND_ID) {
      setError('Advance Coat no se puede eliminar.');
      return;
    }
    const typed = window.prompt(
      `Vas a eliminar "${brand.name}" y sus usuarios (Auth + perfiles). Esto no se puede deshacer.\n\nEscribí ELIMINAR para confirmar:`
    );
    if (typed !== 'ELIMINAR') return;
    setDeletingId(brand.id);
    setError('');
    setInfoMsg('');
    try {
      const result = await adminDeleteBrand(brand.id);
      setInfoMsg(
        `Eliminada ${brand.name}${result.deletedUsers ? ` · ${result.deletedUsers} usuario(s)` : ''}.`
      );
      await load();
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudo eliminar la marca'));
    } finally {
      setDeletingId(null);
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
          <div className="muted">Ingreso</div>
          <strong>{formatCurrency(stats.mrr)}</strong>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 className="card-title">Precios públicos (ARS / mes)</h3>
        {!pricesUnlocked ? (
          <form onSubmit={(e) => void handleUnlockPrices(e)}>
            <p className="muted" style={{ marginTop: 0 }}>
              Para ver y cambiar los precios, ingresá la clave.
            </p>
            <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="pricePin">Clave</label>
                <input
                  id="pricePin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={pricePin}
                  onChange={(e) => setPricePin(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={unlockingPrices || !pricePin}>
                {unlockingPrices ? 'Abriendo…' : 'Ver precios'}
              </button>
            </div>
          </form>
        ) : (
          <>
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
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setPricesUnlocked(false);
                  setPricePin('');
                }}
              >
                Ocultar
              </button>
            </div>
          </>
        )}
      </div>

      <div className="row" style={{ gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-ghost" onClick={() => void load()}>
          Recargar
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setShowCreate((v) => !v)}
        >
          {showCreate ? 'Cerrar formulario' : 'Nueva marca'}
        </button>
      </div>

      {showCreate ? (
        <form className="card" style={{ marginBottom: 16 }} onSubmit={(e) => void handleCreate(e)}>
          <h3 className="card-title">Crear marca</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            Crea la marca, el dueño y la sucursal principal. El dueño puede iniciar sesión con ese
            email.
          </p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: 12,
            }}
          >
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="newBrandName">Marca</label>
              <input
                id="newBrandName"
                required
                value={newBrandName}
                onChange={(e) => setNewBrandName(e.target.value)}
              />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="newOwnerName">Dueño</label>
              <input
                id="newOwnerName"
                required
                value={newOwnerName}
                onChange={(e) => setNewOwnerName(e.target.value)}
              />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="newEmail">Email</label>
              <input
                id="newEmail"
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="newPassword">Contraseña</label>
              <input
                id="newPassword"
                type="text"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="newPhone">Teléfono</label>
              <input id="newPhone" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="newPlanId">Plan</label>
              <select
                id="newPlanId"
                value={newPlanId}
                onChange={(e) => setNewPlanId(e.target.value as PlanId)}
              >
                {PLAN_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
            <input
              type="checkbox"
              checked={newExempt}
              onChange={(e) => setNewExempt(e.target.checked)}
            />
            Acceso personalizado (sin cobro Mercado Pago)
          </label>
          <div style={{ marginTop: 14 }}>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? 'Creando…' : 'Crear marca'}
            </button>
          </div>
        </form>
      ) : null}

      {infoMsg ? <p className="muted">{infoMsg}</p> : null}
      {error ? <p className="error-text">{error}</p> : null}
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
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleEnter(b.id)}
                  >
                    <LogIn size={14} /> Entrar
                  </button>
                  {b.id !== ADVANCE_BRAND_ID ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={deletingId === b.id || savingId === b.id}
                      onClick={() => void handleDelete(b)}
                      title="Eliminar marca y usuarios"
                    >
                      <Trash2 size={14} /> {deletingId === b.id ? 'Eliminando…' : 'Eliminar'}
                    </button>
                  ) : null}
                </div>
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
