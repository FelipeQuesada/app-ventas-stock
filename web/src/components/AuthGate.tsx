import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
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
  const [prices, setPrices] = useState({ pro: 25000, enterprise: 65000 });
  const [planId, setPlanId] = useState<'pro' | 'enterprise'>(preferredPlan);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgOk, setMsgOk] = useState(false);
  const [mpInitPoint, setMpInitPoint] = useState<string | null>(null);
  /** Email de la cuenta COMPRADOR de prueba en MP (no el Gmail de Control+). */
  const [testBuyerEmail, setTestBuyerEmail] = useState('');

  useEffect(() => {
    void fetchPublicPlansConfig()
      .then((cfg) => setPrices(cfg.prices))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      void onRefresh();
    }, 5000);
    return () => window.clearInterval(id);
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
            Elegí el plan y te redirigimos a Mercado Pago. Cuando el pago figure aprobado, esta
            pantalla se cierra sola.
          </p>

          <div className="verify-email-tips" style={{ marginBottom: 16 }}>
            <p>
              Estás usando <strong>credenciales de prueba</strong> de Mercado Pago. Tu Gmail (
              {email || 'cuenta'}) no sirve como pagador. Creá un comprador en{' '}
              <a
                href="https://www.mercadopago.com.ar/developers/panel/app"
                target="_blank"
                rel="noreferrer"
              >
                Developers → Tu app → Cuentas de prueba
              </a>{' '}
              (tipo <strong>Comprador</strong>) y pegá acá el email <code>@testuser.com</code>.
            </p>
          </div>

          <div className="field" style={{ textAlign: 'left', marginBottom: 14 }}>
            <label htmlFor="mpTestBuyer">Email comprador de prueba (MP)</label>
            <input
              id="mpTestBuyer"
              type="email"
              value={testBuyerEmail}
              onChange={(e) => setTestBuyerEmail(e.target.value)}
              placeholder="ej: test_user_xxxxx@testuser.com"
              autoComplete="off"
            />
          </div>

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
                  const buyer = testBuyerEmail.trim().toLowerCase();
                  if (!buyer.includes('@')) {
                    setMsgOk(false);
                    setMsg(
                      'Pegá el email del comprador de prueba de Mercado Pago (@testuser.com) antes de pagar.'
                    );
                    return;
                  }
                  setBusy(true);
                  setMsg('');
                  setMsgOk(false);
                  setMpInitPoint(null);
                  void startSubscriptionCheckout({
                    brandId,
                    planId,
                    payerEmail: buyer,
                  })
                    .then((result) => {
                      const hint = formatSandboxCheckoutMessage(result);
                      if (hint || result.sandbox) {
                        setMsgOk(true);
                        setMsg(
                          hint ||
                            `Checkout listo. En Mercado Pago iniciá sesión con el comprador de prueba (${buyer}): usuario y clave los da el panel de Cuentas de prueba (no es Gmail).`
                        );
                        setMpInitPoint(result.initPoint);
                      } else {
                        const okReal = window.confirm(
                          'ATENCIÓN: las credenciales de Mercado Pago son de PRODUCCIÓN.\n\n' +
                            'Si seguís, el cobro es con plata real ($' +
                            (planId === 'pro' ? prices.pro : prices.enterprise).toLocaleString(
                              'es-AR'
                            ) +
                            ').\n\n' +
                            'Para probar sin cobrar, en Firebase usá el Access Token de PRUEBA y un comprador de Cuentas de prueba.\n\n¿Cobrar de verdad?'
                        );
                        if (!okReal) {
                          setMsgOk(false);
                          setMsg('Cancelado: no se abrió Mercado Pago (evitaste un cobro real).');
                          return;
                        }
                        window.location.href = result.initPoint;
                      }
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

  if (!profile) {
    return (
      <div className="loading-screen" style={{ flexDirection: 'column', gap: 12, padding: 24 }}>
        <p style={{ margin: 0, textAlign: 'center' }}>
          Estamos preparando tu marca…
        </p>
        <p className="muted" style={{ margin: 0, textAlign: 'center', maxWidth: 420 }}>
          {profileError
            ? `Firestore: ${profileError}`
            : 'Si acabás de registrarte, esperá un segundo o tocá reintentar.'}
        </p>
        <button
          type="button"
          className="btn btn-primary"
          disabled={retrying}
          onClick={() => {
            setRetrying(true);
            void refreshProfile().finally(() => setRetrying(false));
          }}
        >
          {retrying ? 'Reintentando…' : 'Reintentar'}
        </button>
        <Link to="/register" className="btn btn-secondary">
          Completar registro
        </Link>
        <button type="button" className="btn btn-ghost" onClick={() => void signOutUser()}>
          Cerrar sesión
        </button>
      </div>
    );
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
            Confirmá tu correo <strong>{user.email}</strong> para mayor seguridad. Podés hacerlo
            desde <Link to="/brand">Mi marca</Link>.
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
