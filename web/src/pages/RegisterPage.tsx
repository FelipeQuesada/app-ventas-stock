import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff, ArrowLeft } from 'lucide-react';
import { isValidCuitCuil } from '@advance-coat/shared';
import { useAuth } from '../context/AuthContext';
import { getAuthErrorMessage, registerBrandOwner, signInWithGoogle } from '../services/auth';

type Step = 1 | 2;

/** Alta del plan Inicio (prueba 3 meses). Pro/Empresa van a /checkout. */
export function RegisterPage() {
  const { user, profile, loading, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const paidPlan = searchParams.get('plan');
  const [step, setStep] = useState<Step>(1);

  const [brandName, setBrandName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [cuit, setCuit] = useState('');

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const stepLabel = useMemo(() => {
    if (step === 1) return 'Creá tu cuenta';
    return 'Datos de tu marca';
  }, [step]);

  if (loading) return <div className="loading-screen">Cargando…</div>;
  if (paidPlan === 'pro' || paidPlan === 'enterprise') {
    return <Navigate to={`/checkout?plan=${paidPlan}`} replace />;
  }
  if (user && profile?.brandId) return <Navigate to="/app" replace />;
  const googleSession = Boolean(user?.email && !profile);

  function goNextFromStep1(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (brandName.trim().length < 2) {
      setError('Ingresá el nombre de tu marca.');
      return;
    }
    if (!googleSession && !email.trim()) {
      setError('Ingresá un email válido.');
      return;
    }
    if (!googleSession && password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (!acceptedTerms) {
      setError('Tenés que aceptar los términos para continuar.');
      return;
    }
    setStep(2);
  }

  async function createTrialAccount(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!ownerName.trim()) {
      setError('Ingresá tu nombre.');
      return;
    }
    const cuitTrim = cuit.replace(/\D/g, '');
    if (cuitTrim && !isValidCuitCuil(cuitTrim)) {
      setError('El CUIT/CUIL no es válido.');
      return;
    }

    setSubmitting(true);
    try {
      await registerBrandOwner({
        email: googleSession ? user?.email || email : email,
        password,
        ownerName,
        brandName,
        planId: 'starter',
        phone,
        cuit: cuitTrim || undefined,
      });
      await refreshProfile();
      navigate('/app', { replace: true });
    } catch (err) {
      setError(getAuthErrorMessage(err));
      await refreshProfile().catch(() => undefined);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="register-page">
      <aside className="register-aside">
        <Link to="/" className="register-aside-logo">
          Control<span>+</span>
        </Link>
        <div className="register-aside-copy">
          <h1>Probá Control+ 3 meses gratis</h1>
          <p>
            Plan Inicio: ventas, stock y caja sin tarjeta. Si necesitás equipo y reportes,{' '}
            <Link to="/checkout?plan=pro" style={{ color: '#93c5fd' }}>
              contratá Pro
            </Link>
            .
          </p>
          <ul className="register-aside-points">
            <li>3 meses de prueba sin tarjeta</li>
            <li>1 usuario (dueño)</li>
            <li>Hasta 300 productos</li>
          </ul>
        </div>
      </aside>

      <main className="register-main">
        <div className="register-card">
          <Link to="/" className="register-mobile-logo">
            Control<span>+</span>
          </Link>
          <div className="register-progress" aria-hidden>
            <span className={step >= 1 ? 'is-on' : ''} />
            <span className={step >= 2 ? 'is-on' : ''} />
          </div>
          <p className="register-step-meta">
            Paso {step} de 2 · {stepLabel}
          </p>

          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.form
                key="step1"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                onSubmit={goNextFromStep1}
              >
                <h2>Plan Inicio</h2>
                <p className="subtitle">Nombre de tu marca y tu email para empezar la prueba.</p>

                <div className="field">
                  <label htmlFor="brandName">Nombre de tu marca</label>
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

                {googleSession ? (
                  <p className="subtitle">
                    Google confirmó {user?.email}. Completá el nombre de tu marca y, en el paso
                    siguiente, los datos del negocio.
                  </p>
                ) : (
                  <>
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
                          placeholder="Definí tu contraseña"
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
                  </>
                )}

                <label className="register-check">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                  />
                  <span>Al continuar, aceptás los términos de uso de Control+.</span>
                </label>

                {error && <p className="error-text">{error}</p>}

                <button className="btn btn-primary" type="submit" style={{ width: '100%' }}>
                  Continuar
                </button>
                {!googleSession && (
                  <button
                    className="btn btn-secondary google-btn"
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setError('');
                      setSubmitting(true);
                      void signInWithGoogle()
                        .then(({ profile: nextProfile }) => {
                          if (nextProfile?.brandId) navigate('/app', { replace: true });
                        })
                        .catch((err) => setError(getAuthErrorMessage(err)))
                        .finally(() => setSubmitting(false));
                    }}
                  >
                    Continuar con Google
                  </button>
                )}
              </motion.form>
            )}

            {step === 2 && (
              <motion.form
                key="step2"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                onSubmit={(e) => void createTrialAccount(e)}
              >
                <button
                  type="button"
                  className="register-back"
                  onClick={() => {
                    setError('');
                    setStep(1);
                  }}
                >
                  <ArrowLeft size={16} /> Volver
                </button>
                <h2>Datos de tu marca</h2>
                <p className="subtitle">Tu nombre y un contacto. El CUIT/CUIL es opcional.</p>

                <div className="field">
                  <label htmlFor="ownerName">Tu nombre</label>
                  <input
                    id="ownerName"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Nombre y apellido"
                    autoFocus
                    required
                  />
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

                {error && <p className="error-text">{error}</p>}

                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={submitting}
                  style={{ width: '100%' }}
                >
                  {submitting ? 'Creando tu marca…' : 'Empezar prueba gratis'}
                </button>
              </motion.form>
            )}
          </AnimatePresence>

          {step === 1 && (
            <p className="muted register-footer-link">
              ¿Querés Pro o Empresa? <Link to="/checkout?plan=pro">Ir al checkout</Link>
              <br />
              ¿Sos empleado? <Link to="/join">Unite con el código de tu marca</Link>
              <br />
              ¿Ya tenés cuenta? <Link to="/login">Iniciar sesión</Link>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
