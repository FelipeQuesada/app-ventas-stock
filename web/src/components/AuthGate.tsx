import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  PLAN_DEFINITIONS,
  formatCurrency,
  isBrandAdminRole,
  isPaidPlanId,
  isSuperAdminRole,
  normalizePlanId,
} from '@advance-coat/shared';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import { AppShell } from './AppShell';
import { signOutUser } from '../services/auth';
import {
  fetchPublicPlansConfig,
  formatSandboxCheckoutMessage,
  getCallableErrorMessage,
  startSubscriptionCheckout,
} from '../services/billing';

const MP_CHECKOUT_FLAG = 'controlmas.mpCheckoutPending';

function PaymentRequiredScreen({
  brandId,
  brandName,
  preferredPlan,
  email,
  onRefresh,
}: {
  brandId: string;
  brandName: string;
  preferredPlan: 'pro' | 'enterprise';
  email: string | null;
  onRefresh: () => Promise<void>;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const handledMpReturn = useRef(false);
  const [prices, setPrices] = useState({ pro: 25000, enterprise: 65000 });
  const [planId, setPlanId] = useState<'pro' | 'enterprise'>(preferredPlan);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgOk, setMsgOk] = useState(false);
  const [mpInitPoint, setMpInitPoint] = useState<string | null>(null);

  useEffect(() => {
    void fetchPublicPlansConfig()
      .then((cfg) => setPrices(cfg.prices))
      .catch(() => undefined);
  }, []);

  // Vuelta desde Mercado Pago: si el plan no se activó → compra cancelada (como en SISMO).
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
    setChecking(true);
    setMsg('');
    setMsgOk(false);

    void (async () => {
      for (let i = 0; i < 5; i++) {
        await onRefresh();
        if (!alive) return;
        await new Promise((r) => window.setTimeout(r, 900));
      }
      if (!alive) return;
      try {
        sessionStorage.removeItem(MP_CHECKOUT_FLAG);
      } catch {
        // ignore
      }
      setChecking(false);
      setMsgOk(false);
      setMsg(
        'Compra cancelada. No se completó el pago en Mercado Pago. Podés intentar de nuevo cuando quieras.'
      );
    })();

    return () => {
      alive = false;
    };
    // Solo al montar / primer mp=return (handledMpReturn evita reentradas).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onRefresh]);

  return (
    <div className="register-page">
      <aside className="register-aside">
        <Link to="/" className="register-aside-logo">
          Control<span>+</span>
        </Link>
        <div className="register-aside-copy">
          <h1>Activá {brandName} con el primer pago</h1>
          <p>
            La cuenta ya está creada, pero sin cobro no hay acceso a ventas ni stock. Completá la
            suscripción en Mercado Pago y volvé acá.
          </p>
        </div>
      </aside>
      <main className="register-main">
        <motion.div
          className="register-card"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <h2>Completá el pago</h2>
          <p className="subtitle">
            Elegí el plan y te redirigimos a Mercado Pago
            {email ? (
              <>
                {' '}
                con <strong>{email}</strong>
              </>
            ) : null}
            . Cuando el pago figure aprobado, esta pantalla se cierra sola.
          </p>

          <div className="register-plan-options" role="radiogroup" aria-label="Plan">
            <label className={`register-plan-option ${planId === 'pro' ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name="paywall-plan"
                checked={planId === 'pro'}
                onChange={() => setPlanId('pro')}
              />
              <span className="register-plan-option-body">
                <strong>{PLAN_DEFINITIONS.pro.name}</strong>
                <span className="register-plan-price">
                  {formatCurrency(prices.pro)}
                  <small>/mes</small>
                </span>
              </span>
            </label>
            <label
              className={`register-plan-option ${planId === 'enterprise' ? 'is-selected' : ''}`}
            >
              <input
                type="radio"
                name="paywall-plan"
                checked={planId === 'enterprise'}
                onChange={() => setPlanId('enterprise')}
              />
              <span className="register-plan-option-body">
                <strong>{PLAN_DEFINITIONS.enterprise.name}</strong>
                <span className="register-plan-price">
                  {formatCurrency(prices.enterprise)}
                  <small>/mes</small>
                </span>
              </span>
            </label>
          </div>

          {msg ? (
            <p
              className={`verify-email-msg ${msgOk ? 'is-ok' : 'is-warn'}`}
              style={{ whiteSpace: 'pre-wrap' }}
            >
              {msg}
            </p>
          ) : null}

          <div className="paywall-actions">
            {mpInitPoint ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  window.location.href = mpInitPoint;
                }}
              >
                Ir a Mercado Pago
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || checking}
                onClick={() => {
                  const payer = (email || '').trim().toLowerCase();
                  if (!payer.includes('@')) {
                    setMsgOk(false);
                    setMsg('Necesitamos el email de tu cuenta para abrir Mercado Pago.');
                    return;
                  }
                  setBusy(true);
                  setMsg('');
                  setMsgOk(false);
                  setMpInitPoint(null);
                  void startSubscriptionCheckout({
                    brandId,
                    planId,
                    payerEmail: payer,
                  })
                    .then((result) => {
                      const hint = formatSandboxCheckoutMessage(result);
                      if (hint || result.sandbox) {
                        setMsgOk(false);
                        setMsg(
                          (hint ||
                            'El Access Token en Firebase sigue siendo de PRUEBA. Para cobrar de verdad, poné el Access Token de PRODUCCIÓN en el secreto MP_ACCESS_TOKEN y volvé a intentar.') +
                            '\n\nLink de prueba listo abajo si querés probar igual.'
                        );
                        setMpInitPoint(result.initPoint);
                        return;
                      }
                      const okReal = window.confirm(
                        `Vas a pagar Control+ ${PLAN_DEFINITIONS[planId].name} con Mercado Pago: $${(
                          planId === 'pro' ? prices.pro : prices.enterprise
                        ).toLocaleString('es-AR')} / mes.\n\n¿Continuar?`
                      );
                      if (!okReal) {
                        setMsgOk(false);
                        setMsg('Compra cancelada. No se abrió Mercado Pago.');
                        return;
                      }
                      try {
                        sessionStorage.setItem(MP_CHECKOUT_FLAG, '1');
                      } catch {
                        // ignore
                      }
                      window.location.href = result.initPoint;
                    })
                    .catch((err) => {
                      setMsgOk(false);
                      setMsg(getCallableErrorMessage(err, 'No se pudo abrir Mercado Pago'));
                    })
                    .finally(() => setBusy(false));
                }}
              >
                {busy ? 'Abriendo Mercado Pago…' : `Pagar ${PLAN_DEFINITIONS[planId].name}`}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || checking}
              onClick={() => {
                setChecking(true);
                setMsg('');
                void onRefresh()
                  .then(() => {
                    setMsgOk(false);
                    setMsg(
                      'Todavía no figura el pago. Si acabás de pagar, esperá unos segundos y volvé a comprobar.'
                    );
                  })
                  .finally(() => setChecking(false));
              }}
            >
              {checking ? 'Comprobando…' : 'Ya pagué'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void signOutUser()}>
              Cerrar sesión
            </button>
          </div>
        </motion.div>
      </main>
    </div>
  );
}

function MissingProfileRedirect({
  onRetry,
  profileError,
}: {
  onRetry: () => Promise<void>;
  profileError: string | null;
}) {
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await onRetry().catch(() => undefined);
      await new Promise((r) => window.setTimeout(r, 800));
      if (!alive) return;
      await onRetry().catch(() => undefined);
      if (!alive) return;
      setGaveUp(true);
    })();
    return () => {
      alive = false;
    };
  }, [onRetry]);

  useEffect(() => {
    if (!gaveUp) return;
    void signOutUser();
  }, [gaveUp]);

  if (!gaveUp) {
    return <div className="loading-screen">Cargando…</div>;
  }

  return <Navigate to="/login" replace state={{ profileError }} />;
}

export function AuthGate() {
  const { user, emailVerified, profile, loading, profileError, refreshProfile, refreshUser } =
    useAuth();
  const { brand, loading: brandLoading, entitlement, canWrite, refreshBrand } = useBrand();
  const location = useLocation();
  const [retrying, setRetrying] = useState(false);

  const checkEmailConfirmed = useCallback(async () => {
    const fresh = await refreshUser();
    return Boolean(fresh?.emailVerified);
  }, [refreshUser]);

  const refreshAfterPayment = useCallback(async () => {
    await refreshBrand();
  }, [refreshBrand]);

  // Un reintento automático si Auth llegó antes que el perfil del registro
  useEffect(() => {
    if (!user || profile || loading) return;
    const t = window.setTimeout(() => {
      void refreshProfile();
    }, 600);
    return () => window.clearTimeout(t);
  }, [user, profile, loading, refreshProfile]);

  if (loading || brandLoading) {
    return <div className="loading-screen">Cargando…</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (!profile && profileError) {
    return <MissingProfileRedirect onRetry={refreshProfile} profileError={profileError} />;
  }

  if (!profile) {
    return <Navigate to="/completar-cuenta" replace />;
  }

  if (profile.pendingApproval) {
    return (
      <div className="loading-screen" style={{ flexDirection: 'column', gap: 12, padding: 24 }}>
        <p style={{ margin: 0, textAlign: 'center', fontSize: 18, fontWeight: 600 }}>
          Tu acceso está pendiente de aprobación
        </p>
        <p className="muted" style={{ margin: 0, textAlign: 'center', maxWidth: 420 }}>
          Un administrador de tu marca tiene que validar tu cuenta. Cuando lo haga, volvé a entrar
          con el mismo email.
        </p>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={retrying}
          onClick={() => {
            setRetrying(true);
            void refreshProfile().finally(() => setRetrying(false));
          }}
        >
          {retrying ? 'Revisando…' : 'Ya me aprobaron'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void signOutUser()}>
          Cerrar sesión
        </button>
      </div>
    );
  }

  if (profile.active === false) {
    return (
      <div className="loading-screen" style={{ flexDirection: 'column', gap: 12, padding: 24 }}>
        <p style={{ margin: 0, textAlign: 'center', fontSize: 18, fontWeight: 600 }}>
          Tu usuario está desactivado
        </p>
        <p className="muted" style={{ margin: 0, textAlign: 'center', maxWidth: 420 }}>
          Contactá al administrador de tu marca para que reactive tu acceso. Sin eso no podés ver
          ventas, productos ni el resto de la app.
        </p>
        <button type="button" className="btn btn-ghost" onClick={() => void signOutUser()}>
          Cerrar sesión
        </button>
      </div>
    );
  }

  if (isSuperAdminRole(profile.role) && !brand) {
    // Evitar rebote a /platform mientras enterBrand termina de cargar.
    let enteringBrand = false;
    try {
      enteringBrand = Boolean(sessionStorage.getItem('controlplus.activeBrandId'));
    } catch {
      enteringBrand = false;
    }
    if (brandLoading || enteringBrand) {
      return <div className="loading-screen">Abriendo marca…</div>;
    }
    return <Navigate to="/platform" replace />;
  }

  // Cobro pendiente (Pro/Empresa sin primer pago, o trial vencido): no entrar al panel.
  if (
    brand &&
    !canWrite &&
    !brand.billingExempt &&
    !isSuperAdminRole(profile.role)
  ) {
    if (isBrandAdminRole(profile.role)) {
      const preferred: 'pro' | 'enterprise' = isPaidPlanId(brand.planId)
        ? (normalizePlanId(brand.planId) as 'pro' | 'enterprise')
        : 'pro';
      return (
        <PaymentRequiredScreen
          brandId={brand.id}
          brandName={brand.name}
          preferredPlan={preferred === 'enterprise' ? 'enterprise' : 'pro'}
          email={user.email}
          onRefresh={refreshAfterPayment}
        />
      );
    }
    return (
      <div className="loading-screen" style={{ flexDirection: 'column', gap: 12, padding: 24 }}>
        <p style={{ margin: 0, textAlign: 'center', fontSize: 18, fontWeight: 600 }}>
          Tu marca todavía no está activa
        </p>
        <p className="muted" style={{ margin: 0, textAlign: 'center', maxWidth: 420 }}>
          El dueño tiene que completar el pago del plan. Cuando lo haga, vas a poder operar con tu
          usuario.
        </p>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={retrying}
          onClick={() => {
            setRetrying(true);
            void refreshBrand().finally(() => setRetrying(false));
          }}
        >
          {retrying ? 'Revisando…' : 'Ya activaron el plan'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void signOutUser()}>
          Cerrar sesión
        </button>
      </div>
    );
  }

  // Legacy sin brandId: BrandContext ya opera como Advance; no bloquear la app.

  // Si ya puede operar y vuelve de MP, el mensaje va a Plan y suscripción.
  const mpReturn = new URLSearchParams(location.search).get('mp');
  let pendingMpCheckout = false;
  try {
    pendingMpCheckout = sessionStorage.getItem('controlmas.mpCheckoutPending') === '1';
  } catch {
    pendingMpCheckout = false;
  }
  if (
    mpReturn === 'return' ||
    mpReturn === 'pending' ||
    mpReturn === 'failure' ||
    mpReturn === 'cancelled' ||
    pendingMpCheckout
  ) {
    if (canWrite || brand?.billingExempt) {
      return <Navigate to="/app/settings/billing?mp=return" replace />;
    }
    return <Navigate to="/pago/retorno?mp=return" replace />;
  }

  const showTrialBanner =
    brand &&
    entitlement.daysRemaining != null &&
    entitlement.daysRemaining <= 15 &&
    entitlement.canWrite &&
    !brand.billingExempt;

  return (
    <AppShell>
      {user && !emailVerified && !isSuperAdminRole(profile.role) ? (
        <div
          style={{
            background: 'rgba(37, 99, 235, 0.08)',
            borderBottom: '1px solid rgba(37, 99, 235, 0.2)',
            padding: '10px 16px',
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>
            Confirmá tu correo <strong>{user.email}</strong> para mayor seguridad.
            {isBrandAdminRole(profile.role) || isSuperAdminRole(profile.role) ? (
              <>
                {' '}
                Podés hacerlo desde <Link to="/admin/brand">Mi marca</Link>.
              </>
            ) : null}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              void checkEmailConfirmed();
            }}
          >
            Ya confirmé
          </button>
        </div>
      ) : null}
      {showTrialBanner ? (
        <div
          style={{
            background: 'var(--surface-2, #fff7e6)',
            borderBottom: '1px solid var(--border, #ecd9a8)',
            padding: '10px 16px',
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>
            Tu plan vence en <strong>{entitlement.daysRemaining} día(s)</strong>
            {entitlement.trialEndsAt || entitlement.paidPeriodEndsAt
              ? ` (${(entitlement.paidPeriodEndsAt || entitlement.trialEndsAt)!.toLocaleDateString('es-AR')})`
              : ''}
            .
          </span>
          <Link to="/billing" className="btn btn-primary btn-sm">
            Ver planes
          </Link>
        </div>
      ) : null}
      <AnimatePresence mode="wait">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
        >
          <Outlet />
        </motion.div>
      </AnimatePresence>
    </AppShell>
  );
}
