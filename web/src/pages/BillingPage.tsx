import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  PLAN_DEFINITIONS,
  evaluateBrandEntitlement,
  formatCurrency,
  mapSubscriptionBillingLabel,
  normalizePlanId,
} from '@advance-coat/shared';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import {
  cancelSubscription,
  deleteMyAccount,
  fetchPublicPlansConfig,
  formatSandboxCheckoutMessage,
  getCallableErrorMessage,
  listBrandSubscriptionPayments,
  startSubscriptionCheckout,
} from '../services/billing';
import { signOutUser } from '../services/auth';

const MP_CHECKOUT_FLAG = 'controlmas.mpCheckoutPending';

export function BillingPage() {
  const { user } = useAuth();
  const { brand, refreshBrand, isBrandAdmin } = useBrand();
  const [searchParams, setSearchParams] = useSearchParams();
  const handledMpReturn = useRef(false);
  const [prices, setPrices] = useState({ pro: 25000, enterprise: 65000 });
  const [payments, setPayments] = useState<
    Awaited<ReturnType<typeof listBrandSubscriptionPayments>>
  >([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [mpInitPoint, setMpInitPoint] = useState<string | null>(null);

  const entitlement = useMemo(
    () => (brand ? evaluateBrandEntitlement(brand) : null),
    [brand]
  );
  const brandRef = useRef(brand);
  brandRef.current = brand;

  useEffect(() => {
    void fetchPublicPlansConfig()
      .then((cfg) => setPrices(cfg.prices))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!brand?.id) return;
    void listBrandSubscriptionPayments(brand.id).then(setPayments);
  }, [brand?.id]);

  useEffect(() => {
    if (handledMpReturn.current) return;
    const mp = searchParams.get('mp');
    if (mp !== 'return' && mp !== 'pending' && mp !== 'failure' && mp !== 'cancelled') {
      return;
    }
    handledMpReturn.current = true;
    const next = new URLSearchParams(searchParams);
    next.delete('mp');
    setSearchParams(next, { replace: true });

    let alive = true;
    const beforeStatus = brandRef.current?.subscriptionStatus || brandRef.current?.status || '';
    void (async () => {
      for (let i = 0; i < 4; i++) {
        await refreshBrand();
        if (!alive) return;
        await new Promise((r) => window.setTimeout(r, 800));
      }
      if (!alive) return;
      try {
        sessionStorage.removeItem(MP_CHECKOUT_FLAG);
      } catch {
        // ignore
      }
      const after = brandRef.current;
      const afterStatus = after?.subscriptionStatus || after?.status || '';
      const activated =
        afterStatus !== beforeStatus &&
        (after?.subscriptionStatus === 'active' || after?.status === 'active');
      if (activated) {
        setMessage('Pago recibido. Tu plan ya está activo.');
      } else {
        setMessage(
          'Compra cancelada. No se completó el pago en Mercado Pago. Podés intentar de nuevo cuando quieras.'
        );
      }
      if (after?.id) {
        void listBrandSubscriptionPayments(after.id).then(setPayments);
      }
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshBrand]);

  if (!brand) {
    return <div className="loading-screen">Cargando plan…</div>;
  }

  const plan = PLAN_DEFINITIONS[normalizePlanId(brand.planId)];
  const endsAt = entitlement?.paidPeriodEndsAt || entitlement?.trialEndsAt;

  async function hire(planId: 'pro' | 'enterprise') {
    if (!brand || !isBrandAdmin) return;
    const amount = planId === 'pro' ? prices.pro : prices.enterprise;
    const ok = window.confirm(
      `Vas a contratar Control+ ${PLAN_DEFINITIONS[planId].name} por ${formatCurrency(amount)} por mes (ARS).\n\n` +
        `El cobro es recurrente con Mercado Pago. El plan se activa cuando se confirme el primer pago.\n\n¿Continuar?`
    );
    if (!ok) return;
    setBusy(planId);
    setError('');
    setMessage('');
    setMpInitPoint(null);
    try {
      const result = await startSubscriptionCheckout({
        brandId: brand.id,
        planId,
        payerEmail: user?.email || brand.email || undefined,
      });
      const sandboxMsg = formatSandboxCheckoutMessage(result);
      if (sandboxMsg) {
        setMessage(sandboxMsg);
        setMpInitPoint(result.initPoint);
      } else {
        const okReal = window.confirm(
          `Vas a pagar Control+ ${PLAN_DEFINITIONS[planId].name} con Mercado Pago: ${formatCurrency(amount)} / mes.\n\n¿Continuar?`
        );
        if (!okReal) {
          setMessage('Compra cancelada. No se abrió Mercado Pago.');
          return;
        }
        try {
          sessionStorage.setItem(MP_CHECKOUT_FLAG, '1');
        } catch {
          // ignore
        }
        setMessage('Te redirigimos a Mercado Pago para completar la suscripción.');
        window.location.href = result.initPoint;
      }
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudo iniciar el pago'));
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteAccount() {
    const typed = window.prompt(
      'Esto elimina tu usuario y desactiva la marca. Los empleados quedan sin acceso.\n\nEscribí ELIMINAR para confirmar:'
    );
    if (typed !== 'ELIMINAR') return;
    setBusy('delete');
    setError('');
    setMessage('');
    try {
      await deleteMyAccount();
      await signOutUser();
      window.location.href = '/';
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudo eliminar la cuenta'));
      setBusy(null);
    }
  }

  async function handleCancel() {
    if (!brand) return;
    const ok = window.confirm(
      'Vas a cancelar la renovación automática. Seguirás con acceso hasta el fin del período ya abonado. ¿Confirmar?'
    );
    if (!ok) return;
    setBusy('cancel');
    setError('');
    try {
      await cancelSubscription(brand.id);
      await refreshBrand();
      setMessage('Renovación cancelada. El acceso sigue hasta el vencimiento actual.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cancelar');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div style={{ maxWidth: 720 }}>
      <div className="page-header" style={{ marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0 }}>Plan y suscripción</h2>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Precios y activación se confirman en el servidor con Mercado Pago.
          </p>
        </div>
        <Link to="/admin/brand" className="btn btn-ghost btn-sm">
          Volver a marca
        </Link>
      </div>

      {error ? (
        <div className="card" style={{ marginBottom: 12, borderColor: 'var(--danger, #c44)' }}>
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="card" style={{ marginBottom: 12, whiteSpace: 'pre-wrap' }}>
          {message}
          {mpInitPoint ? (
            <p style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  window.location.href = mpInitPoint;
                }}
              >
                Ir a Mercado Pago
              </button>
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 className="card-title">Plan actual</h3>
        <p style={{ margin: '0 0 8px' }}>
          <strong>{plan.name}</strong>
          {brand.billingExempt || brand.customAccess ? ' · Acceso personalizado' : null}
        </p>
        <p className="muted" style={{ margin: 0 }}>
          Estado: {mapSubscriptionBillingLabel(brand.subscriptionStatus) || brand.status}
          {entitlement?.daysRemaining != null
            ? ` · ${entitlement.daysRemaining} día(s) restantes`
            : ''}
        </p>
        {endsAt ? (
          <p className="muted" style={{ margin: '8px 0 0' }}>
            Vence el {format(endsAt, "d 'de' MMMM yyyy", { locale: es })}
          </p>
        ) : null}
        {entitlement && !entitlement.canWrite ? (
          <p style={{ margin: '12px 0 0', color: 'var(--danger, #b33)' }}>
            Modo consulta: podés ver y descargar datos, pero no registrar operaciones hasta
            contratar un plan.
          </p>
        ) : null}
      </div>

      {!brand.billingExempt && !brand.customAccess ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 className="card-title">Contratar</h3>
          <div style={{ display: 'grid', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                alignItems: 'center',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <strong>Pro</strong>
                <div className="muted">{formatCurrency(prices.pro)} / mes</div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!!busy || !isBrandAdmin}
                onClick={() => void hire('pro')}
              >
                {busy === 'pro' ? 'Redirigiendo…' : 'Contratar Pro'}
              </button>
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                alignItems: 'center',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <strong>Empresa</strong>
                <div className="muted">{formatCurrency(prices.enterprise)} / mes</div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!!busy || !isBrandAdmin}
                onClick={() => void hire('enterprise')}
              >
                {busy === 'enterprise' ? 'Redirigiendo…' : 'Contratar Empresa'}
              </button>
            </div>
          </div>
          {brand.mpPreapprovalId && brand.subscriptionStatus === 'active' ? (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ marginTop: 16 }}
              disabled={!!busy}
              onClick={() => void handleCancel()}
            >
              {busy === 'cancel' ? 'Cancelando…' : 'Cancelar renovación'}
            </button>
          ) : null}
          <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>
            A medida: escribinos por WhatsApp. No tiene precio fijo ni checkout automático.
          </p>
        </div>
      ) : (
        <div className="card" style={{ marginBottom: 16 }}>
          <p className="muted" style={{ margin: 0 }}>
            Este comercio tiene condiciones personalizadas. Los cambios de plan los gestiona
            la administración de Control+.
          </p>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 className="card-title">Historial de pagos</h3>
        {payments.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Todavía no hay cobros registrados.
          </p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {payments.map((p) => (
              <li key={p.id} style={{ marginBottom: 8 }}>
                {formatCurrency(p.amount)} · {p.status}
                {p.paidAt || p.createdAt
                  ? ` · ${format(p.paidAt || p.createdAt!, 'dd/MM/yyyy', { locale: es })}`
                  : ''}
                {` · ${PLAN_DEFINITIONS[normalizePlanId(p.planId)].name}`}
              </li>
            ))}
          </ul>
        )}
      </div>

      {isBrandAdmin ? (
        <div className="card" style={{ borderColor: 'rgba(239, 68, 68, 0.35)' }}>
          <h3 className="card-title">Zona de peligro</h3>
          <p className="muted" style={{ margin: '0 0 12px' }}>
            Eliminar cuenta borra tu usuario y desactiva la marca. No se puede deshacer desde la
            app.
          </p>
          <button
            type="button"
            className="btn btn-danger"
            disabled={!!busy}
            onClick={() => void handleDeleteAccount()}
          >
            {busy === 'delete' ? 'Eliminando…' : 'Eliminar cuenta'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
