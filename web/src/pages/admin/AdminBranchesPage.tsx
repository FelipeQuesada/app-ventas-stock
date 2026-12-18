import { useEffect, useState } from 'react';
import { Plus, Pencil, X } from 'lucide-react';
import type { Branch } from '@advance-coat/shared';
import { useBrand } from '../../context/BrandContext';
import {
  createBranch,
  listBranches,
  updateBranch,
} from '../../services/branches';

export function AdminBranchesPage() {
  const { brand, limits, refreshBrand, canWrite } = useBrand();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');

  const max = limits.maxBranches;
  const atLimit = max != null && branches.length >= max;

  async function load() {
    if (!brand?.id) return;
    setLoading(true);
    setError('');
    try {
      setBranches(await listBranches(brand.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las sucursales');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [brand?.id]);

  function openCreate() {
    setCreating(true);
    setEditingId(null);
    setName('');
    setAddress('');
    setPhone('');
    setError('');
    setMessage('');
  }

  function openEdit(b: Branch) {
    setCreating(false);
    setEditingId(b.id);
    setName(b.name);
    setAddress(b.address || '');
    setPhone(b.phone || '');
    setError('');
    setMessage('');
  }

  function closeForm() {
    setCreating(false);
    setEditingId(null);
    setName('');
    setAddress('');
    setPhone('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!brand || !canWrite) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      if (creating) {
        await createBranch({
          name,
          address: address.trim() || undefined,
          phone: phone.trim() || undefined,
          brandId: brand.id,
        });
        setMessage('Sucursal creada.');
      } else if (editingId) {
        await updateBranch(editingId, {
          name,
          address: address.trim() || null,
          phone: phone.trim() || null,
        });
        setMessage('Sucursal actualizada.');
      }
      closeForm();
      await load();
      await refreshBrand();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="loading-screen">Cargando sucursales…</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h3 style={{ margin: 0 }}>Sucursales</h3>
          <p>
            Locales de {brand?.name || 'tu marca'}
            {max != null ? ` · hasta ${max} en tu plan` : ' · sin tope de plan'}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={openCreate}
          disabled={!canWrite || atLimit}
        >
          <Plus size={16} /> Nueva sucursal
        </button>
      </div>

      {atLimit ? (
        <p className="muted" style={{ marginBottom: 12 }}>
          Llegaste al máximo de sucursales de tu plan. Para sumar más, pasá a un plan superior.
        </p>
      ) : null}
      {error && !(creating || editingId) ? <p className="error-text">{error}</p> : null}
      {message ? <p className="muted">{message}</p> : null}

      {(creating || editingId) && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <h3 className="card-title" style={{ margin: 0 }}>
              {creating ? 'Nueva sucursal' : 'Editar sucursal'}
            </h3>
            <button type="button" className="btn btn-ghost btn-sm" onClick={closeForm}>
              <X size={16} />
            </button>
          </div>
          <form onSubmit={(e) => void handleSubmit(e)}>
            <div className="field">
              <label htmlFor="branchName">Nombre</label>
              <input
                id="branchName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Centro, Sucursal Norte…"
              />
            </div>
            <div className="field">
              <label htmlFor="branchAddress">Dirección (opcional)</label>
              <input
                id="branchAddress"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="branchPhone">Teléfono (opcional)</label>
              <input
                id="branchPhone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            {error ? <p className="error-text">{error}</p> : null}
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </form>
        </div>
      )}

      <div className="card">
        {branches.length === 0 ? (
          <p className="muted">Todavía no hay sucursales.</p>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {branches.map((b) => (
              <li
                key={b.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                  alignItems: 'center',
                  padding: '12px 0',
                  borderBottom: '1px solid var(--border, #e5e5e5)',
                }}
              >
                <div>
                  <strong>{b.name}</strong>
                  {b.isDefault ? (
                    <span className="muted" style={{ marginLeft: 8 }}>
                      Principal
                    </span>
                  ) : null}
                  {b.address ? <div className="muted">{b.address}</div> : null}
                  {b.phone ? <div className="muted">{b.phone}</div> : null}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => openEdit(b)}
                  disabled={!canWrite}
                >
                  <Pencil size={14} /> Editar
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
