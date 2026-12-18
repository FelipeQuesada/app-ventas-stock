import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { isSuperAdminRole } from '@advance-coat/shared';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import { AppShell } from './AppShell';
import { resendVerificationEmail, signOutUser } from '../services/auth';

export function AuthGate() {
  const { user, profile, loading, profileError, refreshProfile } = useAuth();
  const { brand, loading: brandLoading, entitlement, canWrite } = useBrand();
  const location = useLocation();
  const [retrying, setRetrying] = useState(false);
  const [resendingMail, setResendingMail] = useState(false);
  const [mailMsg, setMailMsg] = useState('');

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

  if (user && !user.emailVerified && !isSuperAdminRole(profile.role)) {
    return (
      <div className="loading-screen" style={{ flexDirection: 'column', gap: 12, padding: 24 }}>
        <p style={{ margin: 0, textAlign: 'center', fontSize: 18, fontWeight: 600 }}>
          Confirmá tu correo
        </p>
        <p className="muted" style={{ margin: 0, textAlign: 'center', maxWidth: 420 }}>
          Te enviamos un email a <strong>{user.email}</strong>. Hasta confirmarlo no podés operar
          el comercio.
        </p>
        {mailMsg ? <p className="muted">{mailMsg}</p> : null}
        <button
          type="button"
          className="btn btn-primary"
          disabled={resendingMail}
          onClick={() => {
            setResendingMail(true);
            setMailMsg('');
            void resendVerificationEmail()
              .then(() => setMailMsg('Listo: revisá tu bandeja (y spam).'))
              .catch((err) => setMailMsg(err instanceof Error ? err.message : 'No se pudo reenviar'))
              .finally(() => setResendingMail(false));
          }}
        >
          {resendingMail ? 'Enviando…' : 'Reenviar correo'}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            void user.reload().then(() => window.location.reload());
          }}
        >
          Ya confirmé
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
      {!canWrite && brand && !brand.billingExempt ? (
        <div
          style={{
            background: 'var(--surface-2, #fdecea)',
            borderBottom: '1px solid var(--border, #f0c2c0)',
            padding: '10px 16px',
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>
            Modo consulta: {entitlement.reason}. Podés ver datos y contratar un plan.
          </span>
          <Link to="/billing" className="btn btn-primary btn-sm">
            Contratar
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
