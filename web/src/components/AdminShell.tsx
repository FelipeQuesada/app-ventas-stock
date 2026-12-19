import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Shield,
  ArrowLeft,
  LogOut,
  FileText,
  CreditCard,
  Store,
  Settings,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import { signOutUser } from '../services/auth';

const ADMIN_NAV = [
  { to: '/admin', label: 'Resumen', icon: LayoutDashboard, end: true },
  { to: '/admin/invoices', label: 'Ventas con factura', icon: FileText },
  { to: '/admin/payments', label: 'Formas de pago', icon: CreditCard },
  { to: '/admin/branches', label: 'Sucursales', icon: Store },
  { to: '/admin/users', label: 'Usuarios', icon: Users },
  { to: '/admin/brand', label: 'Mi marca', icon: Settings },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const { brand, branches, activeBranchId, setBranch, exitBrand } = useBrand();
  const navigate = useNavigate();

  async function handleLogout() {
    exitBrand();
    await signOutUser();
    navigate('/login', { replace: true });
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <div className="admin-brand-icon">
            <Shield size={20} />
          </div>
          <div>
            <strong>Admin</strong>
            <span>{brand?.name || 'Control+'}</span>
          </div>
        </div>

        <nav className="admin-nav">
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `admin-nav-link ${isActive ? 'active' : ''}`}
              >
                <Icon size={18} />
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        <div className="admin-sidebar-footer">
          <p className="admin-user-name">{profile?.name ?? 'Admin'}</p>
          <p className="admin-user-email">{profile?.email}</p>
          <button type="button" className="admin-back-link" onClick={() => navigate('/app')}>
            <ArrowLeft size={16} /> Volver a la app
          </button>
          <button type="button" className="admin-logout" onClick={() => void handleLogout()}>
            <LogOut size={16} /> Cerrar sesión
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <div>
            <h1>Panel de administración</h1>
            <span className="admin-badge">Solo dueño y admin</span>
          </div>
          {branches.length > 0 ? (
            <div className="admin-branch-scope" role="group" aria-label="Sucursal en vista">
              <span className="admin-branch-scope-label">
                <Store size={14} /> Vista
              </span>
              <div className="admin-branch-chips">
                {branches.length > 1 ? (
                  <button
                    type="button"
                    className={`admin-branch-chip${!activeBranchId ? ' is-active' : ''}`}
                    onClick={() => setBranch(null)}
                  >
                    Todas
                  </button>
                ) : null}
                {branches.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`admin-branch-chip${activeBranchId === b.id ? ' is-active' : ''}`}
                    onClick={() => setBranch(b.id)}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </header>
        <main className="admin-content">{children}</main>
      </div>
    </div>
  );
}
