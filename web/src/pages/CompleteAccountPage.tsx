import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { signOutUser } from '../services/auth';

export function CompleteAccountPage() {
  const { user, profile, loading } = useAuth();

  if (loading) return <div className="loading-screen">Cargando…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (profile?.pendingApproval) return <Navigate to="/app" replace />;
  if (profile?.brandId) return <Navigate to="/app" replace />;

  return (
    <div className="register-page">
      <aside className="register-aside">
        <Link to="/" className="register-aside-logo">
          Control<span>+</span>
        </Link>
        <div className="register-aside-copy">
          <h1>Google confirma tu email. El acceso lo completás vos.</h1>
          <p>
            La cuenta queda creada con {user.email}. Todavía falta decir si vas a crear una marca o
            sumarte a una que ya existe.
          </p>
        </div>
      </aside>

      <main className="register-main">
        <div className="register-card">
          <Link to="/" className="register-mobile-logo">
            Control<span>+</span>
          </Link>
          <h2>¿Cómo vas a usar Control+?</h2>
          <p className="subtitle">
            Entraste con {user.email}. Elegí una opción para no saltear el alta.
          </p>

          <Link to="/register" className="btn btn-primary" style={{ width: '100%', textAlign: 'center' }}>
            Soy dueño: completar datos de mi marca
          </Link>
          <Link
            to="/join"
            className="btn btn-secondary"
            style={{ width: '100%', textAlign: 'center', marginTop: 12 }}
          >
            Soy empleado: poner el código de acceso
          </Link>

          <p className="muted register-footer-link">
            El dueño completa nombre de marca y datos del negocio. El empleado necesita el código que
            le pasa su administrador.
          </p>
          <button type="button" className="btn btn-ghost" style={{ width: '100%' }} onClick={() => void signOutUser()}>
            Usar otra cuenta
          </button>
        </div>
      </main>
    </div>
  );
}
