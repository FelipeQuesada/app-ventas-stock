import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { LandingLogo } from '../components/landing/LandingLogo';
import { evaluateBrandEntitlement } from '@advance-coat/shared';
import { useAuth } from '../context/AuthContext';
import { getCheckoutLeadStatus } from '../services/billing';
import { getBrand } from '../services/brands';
import { signOutUser } from '../services/auth';
import '../styles/landing.css';

const CHECKOUT_LEAD_KEY = 'controlmas.checkoutLeadId';
const MP_CHECKOUT_FLAG = 'controlmas.mpCheckoutPending';

type View = 'checking' | 'cancelled' | 'paid';

export function PagoRetornoPage() {
  const [searchParams] = useSearchParams();
  const { user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const [view, setView] = useState<View>('checking');

  useEffect(() => {
    if (loading) return;
    let alive = true;
    const leadFromUrl = searchParams.get('lead') || '';
    let leadId = leadFromUrl;
    try {
      leadId = leadId || sessionStorage.getItem(CHECKOUT_LEAD_KEY) || '';
    } catch {
      // ignore
    }

    void (async () => {
      let paid = false;

      if (leadId) {
        for (let i = 0; i < 6; i++) {
          try {
            const res = await getCheckoutLeadStatus({ leadId });
            if (res.status === 'paid') {
              paid = true;
              break;
            }
            if (res.status === 'cancelled' || res.status === 'missing') break;
          } catch {
            // seguir
          }
          if (!alive) return;
          await new Promise((r) => window.setTimeout(r, 800));
        }
        if (!paid) {
          try {
            await getCheckoutLeadStatus({ leadId, markAbandoned: true });
          } catch {
            // ignore
          }
        }
      } else if (profile?.brandId) {
        for (let i = 0; i < 5; i++) {
          try {
            const fresh = await getBrand(profile.brandId);
            if (fresh && (evaluateBrandEntitlement(fresh).canWrite || fresh.billingExempt)) {
              paid = true;
              break;
            }
          } catch {
            // seguir
          }
          if (!alive) return;
          await new Promise((r) => window.setTimeout(r, 700));
        }
      }

      if (!alive) return;
      try {
        sessionStorage.removeItem(CHECKOUT_LEAD_KEY);
        sessionStorage.removeItem(MP_CHECKOUT_FLAG);
      } catch {
        // ignore
      }
      setView(paid ? 'paid' : 'cancelled');
    })();

    return () => {
      alive = false;
    };
    // Una sola corrida al volver de MP.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  return (
    <div className="lp lp-legal">
      <nav className="lp-nav is-scrolled">
        <div className="lp-container lp-nav-inner">
          <Link to="/" className="lp-logo-link">
            <LandingLogo />
          </Link>
        </div>
      </nav>
      <main className="lp-container lp-legal-main" style={{ maxWidth: 560 }}>
        {view === 'checking' ? (
          <>
            <h1>Revisando el pago…</h1>
            <p className="lp-legal-updated">Un segundo, estamos confirmando con Mercado Pago.</p>
          </>
        ) : null}

        {view === 'cancelled' ? (
          <>
            <h1>Compra cancelada</h1>
            <p>
              No se completó el pago en Mercado Pago. No se creó ninguna cuenta y no se hizo ningún
              cobro. Podés intentar de nuevo cuando quieras.
            </p>
            <p style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 24 }}>
              <Link to="/checkout?plan=pro" className="lp-btn lp-btn-primary">
                Volver a contratar
              </Link>
              <button
                type="button"
                className="lp-btn"
                onClick={() => {
                  void (async () => {
                    // Si quedó una sesión de cuenta impaga, cerrarla: si no, "/" redirige al paywall.
                    try {
                      await signOutUser();
                    } catch {
                      // ignore
                    }
                    navigate('/', { replace: true });
                  })();
                }}
              >
                Ir al inicio
              </button>
            </p>
          </>
        ) : null}

        {view === 'paid' ? (
          <>
            <h1>Pago recibido</h1>
            <p>
              Tu plan ya está activo. Iniciá sesión con el email y la contraseña que elegiste en el
              checkout.
            </p>
            <p style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 24 }}>
              <Link to={user ? '/app' : '/login'} className="lp-btn lp-btn-primary">
                {user ? 'Entrar al panel' : 'Iniciar sesión'}
              </Link>
            </p>
          </>
        ) : null}
      </main>
    </div>
  );
}
