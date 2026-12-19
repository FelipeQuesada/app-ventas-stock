import { useEffect, useState } from 'react';
import { Shield } from 'lucide-react';
import { isSuperAdminEmail } from '@advance-coat/shared';
import { useAuth } from '../../context/AuthContext';
import {
  demotePlatformSuperAdmin,
  getCallableErrorMessage,
  listPlatformSuperAdmins,
  promotePlatformSuperAdmin,
  type PlatformSuperAdmin,
} from '../../services/billing';

export function PlatformAdminsPage() {
  const { profile } = useAuth();
  const canManage = isSuperAdminEmail(profile?.email);
  const [admins, setAdmins] = useState<PlatformSuperAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [actingUid, setActingUid] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      setAdmins(await listPlatformSuperAdmins());
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudieron cargar los super admins'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handlePromote(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setInfoMsg('');
    try {
      await promotePlatformSuperAdmin({ name, email, password });
      setInfoMsg(`${email.trim().toLowerCase()} ya puede entrar como super admin.`);
      setName('');
      setEmail('');
      setPassword('');
      await load();
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudo agregar el super admin'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDemote(admin: PlatformSuperAdmin) {
    if (!window.confirm(`¿Sacar a ${admin.email} como super admin?`)) return;
    setActingUid(admin.uid);
    setError('');
    setInfoMsg('');
    try {
      await demotePlatformSuperAdmin(admin.uid);
      setInfoMsg(`${admin.email} ya no es super admin.`);
      await load();
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudo quitar el super admin'));
    } finally {
      setActingUid(null);
    }
  }

  return (
    <div>
      <div className="admin-hero card" style={{ marginBottom: 20 }}>
        <div className="admin-hero-icon">
          <Shield size={28} />
        </div>
        <div>
          <h2>Super admins</h2>
          <p>Cuentas que pueden entrar al panel de plataforma y gestionar todas las marcas.</p>
        </div>
      </div>

      {error ? <p className="error-text">{error}</p> : null}
      {infoMsg ? <p className="success-text">{infoMsg}</p> : null}

      {canManage ? (
        <form className="card" style={{ marginBottom: 16 }} onSubmit={(e) => void handlePromote(e)}>
          <h3 className="card-title">Crear super admin</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            Armá la cuenta vos: nombre, mail y contraseña. No hace falta que tenga una marca.
          </p>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
            <div className="field" style={{ margin: 0, minWidth: 180, flex: '1 1 180px' }}>
              <label htmlFor="superAdminName">Nombre</label>
              <input
                id="superAdminName"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nombre"
              />
            </div>
            <div className="field" style={{ margin: 0, minWidth: 220, flex: '1 1 220px' }}>
              <label htmlFor="superAdminEmail">Email</label>
              <input
                id="superAdminEmail"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@email.com"
              />
            </div>
            <div className="field" style={{ margin: 0, minWidth: 180, flex: '1 1 180px' }}>
              <label htmlFor="superAdminPassword">Contraseña</label>
              <input
                id="superAdminPassword"
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Creando…' : 'Crear super admin'}
            </button>
          </div>
        </form>
      ) : (
        <div className="card" style={{ marginBottom: 16 }}>
          <p className="muted" style={{ margin: 0 }}>
            Podés ver quiénes son super admin. Solo la cuenta principal puede agregar o quitar.
          </p>
        </div>
      )}

      <div className="card">
        <h3 className="card-title">Cuentas con acceso</h3>
        {loading ? <p className="muted">Cargando…</p> : null}
        {!loading && admins.length === 0 ? <p className="muted">No hay super admins cargados.</p> : null}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Email</th>
                <th>Estado</th>
                {canManage ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {admins.map((admin) => {
                const isRoot = isSuperAdminEmail(admin.email);
                const isSelf = admin.uid === profile?.uid;
                return (
                  <tr key={admin.uid}>
                    <td>
                      <strong>{admin.name}</strong>
                    </td>
                    <td>{admin.email}</td>
                    <td>{admin.active ? 'Activo' : 'Inactivo'}</td>
                    {canManage ? (
                      <td>
                        {isRoot || isSelf ? (
                          <span className="muted">{isRoot ? 'Cuenta principal' : 'Vos'}</span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={actingUid === admin.uid}
                            onClick={() => void handleDemote(admin)}
                          >
                            {actingUid === admin.uid ? 'Quitando…' : 'Quitar'}
                          </button>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
