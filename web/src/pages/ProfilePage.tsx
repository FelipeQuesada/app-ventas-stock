import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LogOut,
  Package,
  ShoppingCart,
  Users,
  Wallet,
  BarChart3,
  Shield,
  Building2,
  Settings,
} from 'lucide-react';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { isBrandAdminRole, isSuperAdminRole } from '@advance-coat/shared';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import { signOutUser, updateUser } from '../services/auth';
import { deleteMyAccount, getCallableErrorMessage } from '../services/billing';
import { storage } from '../lib/firebase';

export function ProfilePage() {
  const { profile, user, refreshProfile } = useAuth();
  const { brand, exitBrand } = useBrand();
  const isAdmin = isBrandAdminRole(profile?.role) || isSuperAdminRole(profile?.role);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [deleting, setDeleting] = useState(false);

  async function handleLogout() {
    if (!window.confirm('¿Cerrar sesión?')) return;
    exitBrand();
    await signOutUser();
  }

  async function handleDeleteAccount() {
    if (isSuperAdminRole(profile?.role)) {
      window.alert('Las cuentas de plataforma no se eliminan desde acá.');
      return;
    }
    const typed = window.prompt(
      'Esto elimina tu usuario' +
        (profile?.role === 'owner' ? ' y desactiva la marca' : '') +
        '.\n\nEscribí ELIMINAR para confirmar:'
    );
    if (typed !== 'ELIMINAR') return;
    setDeleting(true);
    setPhotoError('');
    try {
      await deleteMyAccount();
      exitBrand();
      await signOutUser();
      window.location.href = '/';
    } catch (err) {
      setPhotoError(getCallableErrorMessage(err, 'No se pudo eliminar la cuenta'));
      setDeleting(false);
    }
  }

  async function handlePhoto(file: File | null) {
    if (!file || !user || !profile) return;
    setUploading(true);
    setPhotoError('');
    try {
      const brandPath = brand?.id ?? 'users';
      const path = `brands/${brandPath}/users/${user.uid}-${Date.now()}.jpg`;
      const storageRef = ref(storage, path);
      const contentType = file.type?.startsWith('image/') ? file.type : 'image/jpeg';
      await uploadBytes(storageRef, file, { contentType });
      const url = await getDownloadURL(storageRef);
      await updateUser(user.uid, { photoUrl: url }, { userId: user.uid, userName: profile.name });
      await refreshProfile();
    } catch (err) {
      setPhotoError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  const roleLabel =
    profile?.role === 'super_admin'
      ? 'Super admin'
      : profile?.role === 'owner'
        ? 'Dueño'
        : profile?.role === 'admin'
          ? 'Administrador'
          : 'Empleado';

  return (
    <div style={{ maxWidth: 560 }}>
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="row" style={{ gap: 12, alignItems: 'center' }}>
          {profile?.photoUrl ? (
            <img
              src={profile.photoUrl}
              alt=""
              style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover' }}
            />
          ) : null}
          <div>
            <h3 className="card-title" style={{ margin: 0 }}>
              {profile?.name ?? 'Usuario'}
            </h3>
            <p className="muted" style={{ margin: 0 }}>
              {user?.email}
            </p>
          </div>
        </div>
        <span className="badge badge-muted" style={{ marginTop: 8 }}>
          {roleLabel}
        </span>
        {brand && (
          <p className="muted" style={{ marginTop: 8 }}>
            Marca: <strong>{brand.name}</strong>
          </p>
        )}
        <div className="field" style={{ marginTop: 16 }}>
          <label htmlFor="profilePhoto">Tu foto de perfil</label>
          <input
            id="profilePhoto"
            type="file"
            accept="image/*"
            disabled={uploading}
            onChange={(e) => void handlePhoto(e.target.files?.[0] ?? null)}
          />
          {uploading ? <p className="muted">Subiendo…</p> : null}
          {photoError ? <p className="error-text">{photoError}</p> : null}
        </div>
      </div>

      {isSuperAdminRole(profile?.role) && (
        <Link to="/platform" className="card" style={{ display: 'block', marginBottom: 20 }}>
          <div className="row" style={{ gap: 12 }}>
            <Building2 size={18} color="var(--accent)" />
            <div>
              <strong>Panel de plataforma</strong>
              <div className="muted">Gestionar todas las marcas</div>
            </div>
          </div>
        </Link>
      )}

      {isAdmin && (
        <>
          <Link to="/admin" className="card" style={{ display: 'block', marginBottom: 20 }}>
            <div className="row" style={{ gap: 12 }}>
              <Shield size={18} color="var(--accent)" />
              <div>
                <strong>Panel de administración</strong>
                <div className="muted">Usuarios y facturas de tu marca</div>
              </div>
            </div>
          </Link>
          <Link to="/brand" className="card" style={{ display: 'block', marginBottom: 20 }}>
            <div className="row" style={{ gap: 12 }}>
              <Settings size={18} color="var(--accent)" />
              <div>
                <strong>Configurar marca</strong>
                <div className="muted">Logo, nombre y teléfono del negocio</div>
              </div>
            </div>
          </Link>
        </>
      )}

      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-title">Accesos rápidos</h3>
        <div className="stack" style={{ marginTop: 12 }}>
          <Link to="/sales" className="row" style={{ gap: 12 }}>
            <ShoppingCart size={18} /> Nueva venta
          </Link>
          <Link to="/products" className="row" style={{ gap: 12 }}>
            <Package size={18} /> Productos
          </Link>
          <Link to="/customers" className="row" style={{ gap: 12 }}>
            <Users size={18} /> Clientes
          </Link>
          <Link to="/caja" className="row" style={{ gap: 12 }}>
            <Wallet size={18} /> Caja
          </Link>
          {isAdmin && (
            <Link to="/statistics" className="row" style={{ gap: 12 }}>
              <BarChart3 size={18} /> Estadísticas
            </Link>
          )}
        </div>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <button type="button" className="btn btn-danger" onClick={() => void handleLogout()}>
          <LogOut size={16} /> Cerrar sesión
        </button>
        {!isSuperAdminRole(profile?.role) ? (
          <button
            type="button"
            className="btn btn-ghost"
            style={{ color: 'var(--danger, #b33)' }}
            disabled={deleting}
            onClick={() => void handleDeleteAccount()}
          >
            {deleting ? 'Eliminando cuenta…' : 'Eliminar cuenta'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
