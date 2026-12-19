import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import {
  PLAN_DEFINITIONS,
  formatCurrency,
  isValidCuitCuil,
} from '@advance-coat/shared';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import {
  fetchPublicPlansConfig,
  formatSandboxCheckoutMessage,
  getCallableErrorMessage,
  getCheckoutLeadStatus,
  startPaidCheckoutLead,
} from '../services/billing';

type PaidPlanId = 'pro' | 'enterprise';
type Step = 1 | 2 | 3;

const CHECKOUT_DRAFT_KEY = 'controlmas.checkoutDraft';
const CHECKOUT_LEAD_KEY = 'controlmas.checkoutLeadId';

type CheckoutDraft = {
  step: Step;
  planId: PaidPlanId;
  acceptedTerms: boolean;
  brandName: string;
  ownerName: string;
  email: string;
  phone: string;
  cuit: string;
};

function parsePlan(raw: string | null): PaidPlanId {
  return raw === 'enterprise' ? 'enterprise' : 'pro';
}

function readCheckoutDraft(): CheckoutDraft | null {
  try {
    const raw = sessionStorage.getItem(CHECKOUT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CheckoutDraft>;
    const step = parsed.step === 2 || parsed.step === 3 ? parsed.step : 1;
    return {
      step,
      planId: parsePlan(parsed.planId ?? null),
      acceptedTerms: Boolean(parsed.acceptedTerms),
      brandName: typeof parsed.brandName === 'string' ? parsed.brandName : '',
      ownerName: typeof parsed.ownerName === 'string' ? parsed.ownerName : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      cuit: typeof parsed.cuit === 'string' ? parsed.cuit : '',
    };
  } catch {
    return null;
  }
}

export function CheckoutPage() {
  const { user, profile, loading } = useAuth();
  const { canWrite, loading: brandLoading } = useBrand();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const draft = useMemo(() => readCheckoutDraft(), []);
  const handledMpReturn = useRef(false);
  const [step, setStep] = useState<Step>(() => draft?.step ?? 1);
  const [planId, setPlanId] = useState<PaidPlanId>(
    () => draft?.planId ?? parsePlan(searchParams.get('plan'))
  );
  const [prices, setPrices] = useState({ pro: 25000, enterprise: 65000 });

  const [acceptedTerms, setAcceptedTerms] = useState(() => draft?.acceptedTerms ?? false);
  const [brandName, setBrandName] = useState(() => draft?.brandName ?? '');
  const [ownerName, setOwnerName] = useState(() => draft?.ownerName ?? '');
  const [email, setEmail] = useState(() => draft?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState(() => draft?.phone ?? '');
  const [cuit, setCuit] = useState(() => draft?.cuit ?? '');

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sandboxMsg, setSandboxMsg] = useState('');
  const [mpInitPoint, setMpInitPoint] = useState<string | null>(null);
  const [returnBanner, setReturnBanner] = useState<'cancelled' | 'paid' | null>(null);

  const termsReturnTo = `/checkout?plan=${planId}`;
  const termsHref = `/legal/terminos?return=${encodeURIComponent(termsReturnTo)}`;

  useEffect(() => {
    void fetchPublicPlansConfig()
      .then((cfg) => setPrices(cfg.prices))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const next = parsePlan(searchParams.get('plan'));
    setPlanId(next);
  }, [searchParams]);

  // Vuelta desde Mercado Pago (también el botón Atrás del navegador).
  useEffect(() => {
    const goReturn = () => {
      try {
        if (
          sessionStorage.getItem('controlmas.mpCheckoutPending') ||
          sessionStorage.getItem(CHECKOUT_LEAD_KEY)
        ) {
          navigate('/pago/retorno?mp=return', { replace: true });
        }
      } catch {
        // ignore
      }
    };
    goReturn();
    window.addEventListener('pageshow', goReturn);
    return () => window.removeEventListener('pageshow', goReturn);
  }, [navigate]);

  // Vuelta desde Mercado Pago (sin cuenta creada todavía).
  useEffect(() => {
    if (handledMpReturn.current) return;
    const mp = searchParams.get('mp');
    if (mp !== 'return' && mp !== 'pending' && mp !== 'failure' && mp !== 'cancelled') {
      return;
    }
    handledMpReturn.current = true;
    const leadFromUrl = searchParams.get('lead');
    const next = new URLSearchParams(searchParams);
    next.delete('mp');
    next.delete('lead');
    setSearchParams(next, { replace: true });

    let leadId = leadFromUrl || '';
    try {
      leadId = leadId || sessionStorage.getItem(CHECKOUT_LEAD_KEY) || '';
    } catch {
      // ignore
    }

    let alive = true;
    void (async () => {
      let status: 'paid' | 'pending' | 'cancelled' | 'missing' = 'cancelled';
      if (leadId) {
        for (let i = 0; i < 6; i++) {
          try {
            const res = await getCheckoutLeadStatus({ leadId });
            status = res.status;
            if (status === 'paid' || status === 'cancelled' || status === 'missing') break;
          } catch {
            // seguir intentando
          }
          if (!alive) return;
          await new Promise((r) => window.setTimeout(r, 900));
        }
        if (status === 'pending') {
          try {
            await getCheckoutLeadStatus({ leadId, markAbandoned: true });
          } catch {
            // ignore
          }
          status = 'cancelled';
        }
      }
      if (!alive) return;
      try {
        sessionStorage.removeItem(CHECKOUT_LEAD_KEY);
        sessionStorage.removeItem('controlmas.mpCheckoutPending');
      } catch {
        // ignore
      }
      if (status === 'paid') {
        setReturnBanner('paid');
        setError('');
      } else {
        setReturnBanner('cancelled');
        setStep(1);
      }
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const payload: CheckoutDraft = {
      step,
      planId,
      acceptedTerms,
      brandName,
      ownerName,
      email,
      phone,
      cuit,
    };
    try {
      sessionStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota / private mode
    }
  }, [step, planId, acceptedTerms, brandName, ownerName, email, phone, cuit]);

  const price = planId === 'enterprise' ? prices.enterprise : prices.pro;
  const plan = PLAN_DEFINITIONS[planId];

  const stepLabel = useMemo(() => {
    if (step === 1) return 'Tu plan';
    if (step === 2) return 'Tus datos';
    return 'Resumen y pago';
  }, [step]);

  if (loading || (user && brandLoading)) return <div className="loading-screen">Cargando…</div>;
  // Solo si el plan ya está pago. Si no, no mandar al paywall de /app.
  if (user && profile?.brandId && canWrite) return <Navigate to="/app" replace />;

  function selectPlan(next: PaidPlanId) {
    setPlanId(next);
    setSearchParams({ plan: next }, { replace: true });
  }

  function goAccount(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!acceptedTerms) {
      setError('Tenés que aceptar las bases y condiciones para continuar.');
      return;
    }
    setStep(2);
  }

  function goSummary(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (brandName.trim().length < 2) {
      setError('Ingresá el nombre de tu marca.');
      return;
    }
    if (!ownerName.trim()) {
      setError('Ingresá tu nombre.');
      return;
    }
    if (!email.trim()) {
      setError('Ingresá un email válido.');
      return;
    }
    if (password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    const cuitTrim = cuit.replace(/\D/g, '');
    if (cuitTrim && !isValidCuitCuil(cuitTrim)) {
      setError('El CUIT/CUIL no es válido.');
      return;
    }
    setStep(3);
  }

  async function payNow(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setReturnBanner(null);
    setSubmitting(true);
    const cuitTrim = cuit.replace(/\D/g, '');
    try {
      const result = await startPaidCheckoutLead({
        email: email.trim().toLowerCase(),
        password,
        ownerName: ownerName.trim(),
        brandName: brandName.trim(),
        planId,
        phone: phone.trim() || undefined,
        cuit: cuitTrim || undefined,
      });
      try {
        sessionStorage.setItem(CHECKOUT_LEAD_KEY, result.leadId);
        sessionStorage.setItem('controlmas.mpCheckoutPending', '1');
        sessionStorage.removeItem(CHECKOUT_DRAFT_KEY);
      } catch {
        // ignore
      }
      const hint = formatSandboxCheckoutMessage(result);
      if (hint) {
        setSandboxMsg(hint);
        setMpInitPoint(result.initPoint);
      } else {
        window.location.href = result.initPoint;
      }
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudo abrir Mercado Pago'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="register-page checkout-page">
      <aside className="register-aside checkout-aside">
        <Link to="/" className="register-aside-logo">
          Control<span>+</span>
        </Link>
        <div className="checkout-cart">
          <p className="checkout-cart-label">Tu compra</p>
          <h1>{plan.name}</h1>
          <p className="checkout-cart-price">
            {formatCurrency(price)}
            <small>/mes</small>
          </p>
          <p className="checkout-cart-desc">{plan.description}</p>
          <ul className="register-aside-points">
            <li>Suscripción mensual con Mercado Pago</li>
            <li>Se activa con el primer pago</li>
            <li>Podés cancelar la renovación cuando quieras</li>
          </ul>
          <p className="checkout-cart-note">
            ¿Querés la prueba gratis?{' '}
            <Link to="/register">Plan Inicio · 3 meses</Link>
          </p>
        </div>
      </aside>

      <main className="register-main">
        <div className="register-card">
          <Link to="/" className="register-mobile-logo">
            Control<span>+</span>
          </Link>

          <div className="checkout-mobile-summary" aria-hidden={step === 1 ? undefined : true}>
            <strong>{plan.name}</strong>
            <span>
              {formatCurrency(price)}
              <small>/mes</small>
            </span>
          </div>

          <div className="register-progress" aria-hidden>
            <span className={step >= 1 ? 'is-on' : ''} />
            <span className={step >= 2 ? 'is-on' : ''} />
            <span className={step >= 3 ? 'is-on' : ''} />
          </div>
          <p className="register-step-meta">
            Paso {step} de 3 · {stepLabel}
          </p>

          {returnBanner === 'cancelled' ? (
            <p className="error-text" role="status" style={{ marginBottom: 14 }}>
              Compra cancelada. No se completó el pago en Mercado Pago. Podés intentar de nuevo cuando
              quieras — tu cuenta todavía no fue creada.
            </p>
          ) : null}
          {returnBanner === 'paid' ? (
            <p className="verify-email-msg is-ok" role="status" style={{ marginBottom: 14 }}>
              Pago recibido. Ya podés{' '}
              <Link to="/login">iniciar sesión</Link> con el email y la contraseña que elegiste.
            </p>
          ) : null}

          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.form
                key="cart"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                onSubmit={goAccount}
              >
                <h2>Confirmá tu plan</h2>
                <p className="subtitle">
                  Revisá el plan y el precio. Después cargás los datos de tu marca y pagás.
                </p>

                <div className="register-plan-options" role="radiogroup" aria-label="Plan">
                  <label className={`register-plan-option ${planId === 'pro' ? 'is-selected' : ''}`}>
                    <input
                      type="radio"
                      name="checkout-plan"
                      checked={planId === 'pro'}
                      onChange={() => selectPlan('pro')}
                    />
                    <span className="register-plan-option-body">
                      <strong>Pro</strong>
                      <span className="register-plan-price">
                        {formatCurrency(prices.pro)}
                        <small>/mes</small>
                      </span>
                      <span className="muted">{PLAN_DEFINITIONS.pro.description}</span>
                    </span>
                  </label>
                  <label
                    className={`register-plan-option ${planId === 'enterprise' ? 'is-selected' : ''}`}
                  >
                    <input
                      type="radio"
                      name="checkout-plan"
                      checked={planId === 'enterprise'}
                      onChange={() => selectPlan('enterprise')}
                    />
                    <span className="register-plan-option-body">
                      <strong>Empresa</strong>
                      <span className="register-plan-price">
                        {formatCurrency(prices.enterprise)}
                        <small>/mes</small>
                      </span>
                      <span className="muted">{PLAN_DEFINITIONS.enterprise.description}</span>
                    </span>
                  </label>
                </div>

                <label className="register-check">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                  />
                  <span>
                    Acepto las{' '}
                    <Link to={termsHref}>bases y condiciones</Link> y la suscripción mensual
                    recurrente vía Mercado Pago.
                  </span>
                </label>

                {error ? <p className="error-text">{error}</p> : null}

                <button className="btn btn-primary" type="submit" style={{ width: '100%' }}>
                  Continuar con mis datos
                </button>
                <p className="muted register-footer-link">
                  ¿Ya tenés cuenta? <Link to="/login">Iniciar sesión</Link>
                </p>
              </motion.form>
            )}

            {step === 2 && (
              <motion.form
                key="account"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                onSubmit={goSummary}
              >
                <button
                  type="button"
                  className="register-back"
                  onClick={() => {
                    setError('');
                    setStep(1);
                  }}
                >
                  <ArrowLeft size={16} /> Volver al plan
                </button>
                <h2>Datos de tu marca</h2>
                <p className="subtitle">Con esto armamos tu cuenta. El cobro es en el paso siguiente.</p>

                <div className="field">
                  <label htmlFor="brandName">Nombre de la marca</label>
                  <input
                    id="brandName"
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    placeholder="Ejemplo: Mi Kiosco"
                    autoFocus
                    required
                    minLength={2}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ownerName">Tu nombre</label>
                  <input
                    id="ownerName"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Nombre y apellido"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="email">E-mail</label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@ejemplo.com"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="password">Contraseña</label>
                  <div className="password-field">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      required
                      minLength={6}
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar' : 'Mostrar'}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="phone">WhatsApp / teléfono</label>
                  <input
                    id="phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="11 1234-5678"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cuit">CUIT / CUIL (opcional)</label>
                  <input
                    id="cuit"
                    value={cuit}
                    onChange={(e) => setCuit(e.target.value)}
                    placeholder="20-12345678-9"
                    inputMode="numeric"
                  />
                </div>

                {error ? <p className="error-text">{error}</p> : null}

                <button className="btn btn-primary" type="submit" style={{ width: '100%' }}>
                  Ver resumen
                </button>
              </motion.form>
            )}

            {step === 3 && (
              <motion.form
                key="summary"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                onSubmit={(e) => void payNow(e)}
              >
                <button
                  type="button"
                  className="register-back"
                  onClick={() => {
                    setError('');
                    setStep(2);
                  }}
                >
                  <ArrowLeft size={16} /> Volver a datos
                </button>
                <h2>Resumen</h2>
                <p className="subtitle">Revisá todo antes de ir a Mercado Pago.</p>

                <div className="checkout-summary">
                  <div className="checkout-summary-row">
                    <span>Plan</span>
                    <strong>{plan.name}</strong>
                  </div>
                  <div className="checkout-summary-row">
                    <span>Importe</span>
                    <strong>
                      {formatCurrency(price)}
                      <small className="muted"> /mes</small>
                    </strong>
                  </div>
                  <div className="checkout-summary-row">
                    <span>Marca</span>
                    <strong>{brandName.trim()}</strong>
                  </div>
                  <div className="checkout-summary-row">
                    <span>Titular</span>
                    <strong>{ownerName.trim()}</strong>
                  </div>
                  <div className="checkout-summary-row">
                    <span>Email</span>
                    <strong>{email.trim().toLowerCase()}</strong>
                  </div>
                </div>

                <p className="checkout-summary-hint muted">
                  La confirmación del correo la vas a poder hacer después, desde el panel de tu
                  marca. Acá el siguiente paso es pagar.
                </p>

                {error ? <p className="error-text">{error}</p> : null}
                {sandboxMsg ? (
                  <div className="checkout-summary" style={{ whiteSpace: 'pre-wrap', marginBottom: 14 }}>
                    {sandboxMsg}
                  </div>
                ) : null}

                {mpInitPoint ? (
                  <button
                    className="btn btn-primary"
                    type="button"
                    style={{ width: '100%' }}
                    onClick={() => {
                      window.location.href = mpInitPoint;
                    }}
                  >
                    Ir a Mercado Pago
                  </button>
                ) : (
                  <button
                    className="btn btn-primary"
                    type="submit"
                    disabled={submitting}
                    style={{ width: '100%' }}
                  >
                    {submitting
                      ? 'Creando cuenta y abriendo Mercado Pago…'
                      : 'Pagar con Mercado Pago'}
                  </button>
                )}
              </motion.form>
            )}
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
