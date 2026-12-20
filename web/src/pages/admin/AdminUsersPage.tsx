import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, X, Eye, EyeOff, Check, Ban } from 'lucide-react';
import type { BrandRole, UserProfile } from '@advance-coat/shared';
import { useAuth } from '../../context/AuthContext';
import { useBrand } from '../../context/BrandContext';
import {
  listUsers,
  createUserAsAdmin,
  updateUser,
  approvePendingUser,
  rejectPendingUser,
  getAuthErrorMessage,
} from '../../services/auth';
import { listBranches } from '../../services/branches';
import type { Branch } from '@advance-coat/shared';

type FormMode = 'create' | 'edit';

function roleLabel(role: string): string {
  if (role === 'owner') return 'Dueño';
  if (role === 'admin') return 'Admin';
  return 'Empleado';
}

export function AdminUsersPage() {
  const { user, profile } = useAuth();
  const { brand } = useBrand();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<FormMode | null>(null);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<BrandRole>('employee');
  const [branchId, setBranchId] = useState('');
  const [active, setActive] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [actingUid, setActingUid] = useState<string | null>(null);

  const branchName = useMemo(() => {
    const map = new Map(branches.map((b) => [b.id, b.name]));
    return (id?: string | null) => (id ? map.get(id) || '—' : '—');
  }, [branches]);

  const pending = useMemo(
    () => users.filter((u) => u.pendingApproval),
    [users]
  );
  const members = useMemo(
    () => users.filter((u) => !u.pendingApproval),
    [users]
  );

  async function load() {
    setLoading(true);
    try {
      const [u, b] = await Promise.all([
        listUsers(brand?.id),
        brand?.id ? listBranches(brand.id) : Promise.resolve([]),
      ]);
      setUsers(u);
      setBranches(b);
      setError('');
      if (!branchId && b[0]) setBranchId(b.find((x) => x.isDefault)?.id || b[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los usuarios');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (brand?.id) void load();
  }, [brand?.id]);

  function openCreate() {
    setMode('create');
    setEditingUid(null);
    setName('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setRole('employee');
    setBranchId(branches.find((x) => x.isDefault)?.id || branches[0]?.id || '');
    setActive(true);
    setError('');
  }

  function openEdit(u: UserProfile) {
    setMode('edit');
    setEditingUid(u.uid);
    setName(u.name);
    setEmail(u.email);
    setPassword('');
    setShowPassword(false);
    setRole((u.role === 'owner' || u.role === 'admin' ? u.role : 'employee') as BrandRole);
    setBranchId(u.branchId || branches.find((x) => x.isDefault)?.id || branches[0]?.id || '');
    setActive(u.active !== false);
    setError('');
  }

  function closeForm() {
    setMode(null);
    setEditingUid(null);
    setShowPassword(false);
    setError('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setError('');
    try {
      if (mode === 'create') {
        await createUserAsAdmin(email, password, name, role, {
          userId: user.uid,
          userName: profile?.name,
          brandId: brand?.id,
          branchId: branchId || null,
        });
      } else if (editingUid) {
        await updateUser(
          editingUid,
          { name: name.trim(), role, active, branchId: branchId || null },
          { userId: user.uid, userName: profile?.name }
        );
      }
      closeForm();
      await load();
    } catch (err) {
      setError(getAuthErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(u: UserProfile) {
    if (!user || u.uid === user.uid) return;
    const next = u.active === false;
    await updateUser(
      u.uid,
      { active: next },
      { userId: user.uid, userName: profile?.name }
    );
    setUsers((prev) => prev.map((item) => (item.uid === u.uid ? { ...item, active: next } : item)));
  }

  async function handleApprove(u: UserProfile) {
    if (!user) return;
    setActingUid(u.uid);
    setError('');
    try {
      await approvePendingUser(u.uid, { userId: user.uid, userName: profile?.name });
      await load();
    } catch (err) {
      setError(getAuthErrorMessage(err));
    } finally {
      setActingUid(null);
    }
  }

  async function handleReject(u: UserProfile) {
    if (!user) return;
    setActingUid(u.uid);
    setError('');
    try {
      await rejectPendingUser(u.uid, { userId: user.uid, userName: profile?.name });
      await load();
    } catch (err) {
      setError(getAuthErrorMessage(err));
    } finally {
      setActingUid(null);
    }
  }

  if (loading) return <div className="loading-screen">Cargando usuarios…</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h3 style={{ margin: 0 }}>Usuarios</h3>
          <p>Altas, roles, códigos de invitación y validación de empleados</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={openCreate}>
          <Plus size={16} /> Nuevo usuario
        </button>
      </div>

      {error && !mode && <p className="error-text">{error}</p>}

      {pending.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 className="card-title" style={{ marginTop: 0 }}>
            Pendientes de aprobación ({pending.length})
          </h3>
          <p className="muted" style={{ marginTop: 0 }}>
            Se registraron con el código de la marca. Validá para darles acceso.
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Email</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pending.map((u) => (
                  <tr key={u.uid}>
                    <td>
                      <strong>{u.name}</strong>
                    </td>
                    <td>{u.email}</td>
                    <td>
                      <div className="actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={actingUid === u.uid}
                          onClick={() => void handleApprove(u)}
                        >
                          <Check size={14} /> Aprobar
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={actingUid === u.uid}
                          onClick={() => void handleReject(u)}
                        >
                          <Ban size={14} /> Rechazar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {mode && (
        <form className="card" style={{ marginBottom: 16 }} onSubmit={handleSubmit}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <h3 className="card-title" style={{ margin: 0 }}>
              {mode === 'create' ? 'Crear usuario' : 'Editar usuario'}
            </h3>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={closeForm}>
              <X size={16} />
            </button>
          </div>
          <div className="field">
            <label>Nombre</label>
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <label>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={mode === 'edit'}
            />
          </div>
          {mode === 'create' && (
            <div className="field">
              <label>Contraseña temporal</label>
              <div className="password-field">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          )}
          <div className="field">
            <label>Rol</label>
            <select
              className="select-input"
              value={role}
              onChange={(e) => setRole(e.target.value as BrandRole)}
            >
              <option value="employee">Empleado</option>
              <option value="admin">Admin</option>
              {(profile?.role === 'owner' || profile?.role === 'super_admin') && (
                <option value="owner">Dueño</option>
              )}
            </select>
          </div>
          {branches.length > 0 && (
            <div className="field">
              <label>Sucursal</label>
              <select
                className="select-input"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                required
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.isDefault ? ' (Principal)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          {mode === 'edit' && editingUid !== user?.uid && (
            <div className="field">
              <label>Estado</label>
              <select
                className="select-input"
                value={active ? 'active' : 'inactive'}
                onChange={(e) => setActive(e.target.value === 'active')}
              >
                <option value="active">Activo</option>
                <option value="inactive">Desactivado</option>
              </select>
            </div>
          )}
          {error && <p className="error-text">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Guardando…' : mode === 'create' ? 'Crear usuario' : 'Guardar cambios'}
          </button>
        </form>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Email</th>
              <th>Rol</th>
              <th>Sucursal</th>
              <th>Estado</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {members.map((u) => {
              const isActive = u.active !== false;
              return (
                <tr key={u.uid}>
                  <td>
                    <strong>{u.name}</strong>
                  </td>
                  <td>{u.email}</td>
                  <td>{roleLabel(u.role)}</td>
                  <td>{branchName(u.branchId)}</td>
                  <td>
                    <span className={`badge ${isActive ? 'badge-success' : 'badge-muted'}`}>
                      {isActive ? 'Activo' : 'Desactivado'}
                    </span>
                  </td>
                  <td>
                    <div className="actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => openEdit(u)}
                      >
                        <Pencil size={14} />
                      </button>
                      {u.uid !== user?.uid && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleToggleActive(u)}
                        >
                          {isActive ? 'Desactivar' : 'Activar'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
