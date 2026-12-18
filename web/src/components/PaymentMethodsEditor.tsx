import { useEffect, useState } from 'react';
import { Plus, RotateCcw, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import {
  ADVANCE_PAYMENT_METHODS,
  DEFAULT_BRAND_ID,
  STANDARD_PAYMENT_METHODS,
  getPaymentMethodsForBrand,
  slugifyPaymentMethodId,
  type Brand,
  type PaymentMethodOption,
} from '@advance-coat/shared';
import { updateBrand } from '../services/brands';

const ICON_OPTIONS = [
  { value: 'account-balance', label: 'Transferencia / Banco' },
  { value: 'payments', label: 'Efectivo' },
  { value: 'credit-card', label: 'Tarjeta (Débito / Crédito)' },
  { value: 'qr-code', label: 'QR / Billetera' },
];

interface PaymentMethodsEditorProps {
  brand: Brand;
  canConfigure: boolean;
  onSaved?: () => Promise<void> | void;
}

export function PaymentMethodsEditor({
  brand,
  canConfigure,
  onSaved,
}: PaymentMethodsEditorProps) {
  const isAdvance = brand.id === DEFAULT_BRAND_ID;

  const [methods, setMethods] = useState<PaymentMethodOption[]>([]);
  const [newLabel, setNewLabel] = useState('');
  const [newAlias, setNewAlias] = useState('');
  const [newIcon, setNewIcon] = useState('account-balance');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setMethods(
      getPaymentMethodsForBrand({
        brandId: brand.id,
        planId: brand.planId,
        enabledMethodIds: brand.paymentMethodIds,
        customMethods: brand.paymentMethods,
      })
    );
  }, [brand.id, brand.planId, brand.paymentMethodIds, brand.paymentMethods]);

  if (!canConfigure) {
    return (
      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-title">Formas de pago</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          En el plan Inicio podés cobrar con <strong>Efectivo</strong>, <strong>Débito</strong>,{' '}
          <strong>Crédito</strong> y <strong>Transferencia</strong>. Pasá a Pro para agregar o
          quitar formas de pago (QR, Mercado Pago, alias propios, etc.).
        </p>
      </div>
    );
  }

  const presetCatalog = isAdvance
    ? [...ADVANCE_PAYMENT_METHODS, ...STANDARD_PAYMENT_METHODS]
    : STANDARD_PAYMENT_METHODS;
  const availablePresets = presetCatalog.filter(
    (preset, index, arr) =>
      arr.findIndex((p) => p.value === preset.value) === index &&
      !methods.some((m) => m.value === preset.value)
  );

  function handleAddCustom(e: React.FormEvent) {
    e.preventDefault();
    const label = newLabel.trim();
    if (!label) {
      setError('Ingresá un nombre para la forma de pago.');
      return;
    }
    const existingIds = methods.map((m) => m.value);
    const value = slugifyPaymentMethodId(label, existingIds);
    const alias = newAlias.trim();
    const nextItem: PaymentMethodOption = alias
      ? { value, label, icon: newIcon, alias }
      : { value, label, icon: newIcon };
    setMethods((prev) => [...prev, nextItem]);
    setNewLabel('');
    setNewAlias('');
    setError('');
    setMessage('Agregada a la lista. Tocá "Guardar formas de pago" para confirmar.');
  }

  function handleAddPreset(preset: PaymentMethodOption) {
    if (methods.some((m) => m.value === preset.value)) return;
    setMethods((prev) => [...prev, preset]);
    setError('');
    setMessage('');
  }

  function handleRemove(value: string) {
    if (methods.length <= 1) {
      setError('Tiene que quedar al menos una forma de pago activa.');
      return;
    }
    setMethods((prev) => prev.filter((m) => m.value !== value));
    setError('');
    setMessage('');
  }

  function handleMove(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= methods.length) return;
    setMethods((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  function handleRestoreDefaults() {
    setMethods(isAdvance ? [...ADVANCE_PAYMENT_METHODS] : [...STANDARD_PAYMENT_METHODS]);
    setError('');
    setMessage('Lista restaurada. Tocá "Guardar formas de pago" para aplicar.');
  }

  async function handleSave() {
    if (methods.length === 0) {
      setError('Dejá al menos una forma de pago.');
      return;
    }
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await updateBrand(brand.id, {
        paymentMethods: methods,
        paymentMethodIds: methods.map((m) => m.value),
      });
      await onSaved?.();
      setMessage('Formas de pago guardadas.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar las formas de pago');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <h3 className="card-title">Formas de pago</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        Agregá, quitá o reordená las formas de pago que aparecen al registrar una venta. Los
        cambios se aplican para todos los usuarios de <strong>{brand.name}</strong>.
      </p>

      <div style={{ display: 'grid', gap: 8, marginTop: 14 }}>
        {methods.map((pm, index) => (
          <div
            key={pm.value}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 10,
              border: '1px solid var(--border, #e2e8f0)',
              background: 'var(--bg-subtle, #f8fafc)',
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{pm.label}</div>
              {pm.alias ? (
                <div className="muted" style={{ fontSize: 12 }}>
                  Alias: <strong>{pm.alias}</strong>
                </div>
              ) : null}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={saving || index === 0}
                onClick={() => handleMove(index, -1)}
                title="Subir"
                aria-label={`Subir ${pm.label}`}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={saving || index === methods.length - 1}
                onClick={() => handleMove(index, 1)}
                title="Bajar"
                aria-label={`Bajar ${pm.label}`}
              >
                <ArrowDown size={14} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={saving || methods.length <= 1}
                onClick={() => handleRemove(pm.value)}
                title="Quitar forma de pago"
                aria-label={`Quitar ${pm.label}`}
                style={{ color: '#dc2626' }}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>

      {availablePresets.length > 0 ? (
        <div style={{ marginTop: 14 }}>
          <p className="muted" style={{ fontSize: 12, margin: '0 0 8px' }}>
            Agregar rápido:
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {availablePresets.map((preset) => (
              <button
                key={preset.value}
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={saving}
                onClick={() => handleAddPreset(preset)}
              >
                <Plus size={13} /> {preset.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <form
        onSubmit={handleAddCustom}
        style={{
          marginTop: 16,
          paddingTop: 14,
          borderTop: '1px solid var(--border, #e2e8f0)',
          display: 'grid',
          gap: 10,
        }}
      >
        <strong style={{ fontSize: 14 }}>Agregar forma de pago personalizada</strong>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="newPaymentLabel">Nombre</label>
          <input
            id="newPaymentLabel"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Ej: Transferencia Joaco, Cuenta DNI, Modo…"
            disabled={saving}
          />
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 10,
          }}
        >
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="newPaymentIcon">Tipo</label>
            <select
              id="newPaymentIcon"
              value={newIcon}
              onChange={(e) => setNewIcon(e.target.value)}
              disabled={saving}
            >
              {ICON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="newPaymentAlias">Alias / CBU (opcional)</label>
            <input
              id="newPaymentAlias"
              value={newAlias}
              onChange={(e) => setNewAlias(e.target.value)}
              placeholder="Ej: advance.mp"
              disabled={saving}
            />
          </div>
        </div>
        <div>
          <button type="submit" className="btn btn-secondary btn-sm" disabled={saving}>
            <Plus size={14} /> Agregar a la lista
          </button>
        </div>
      </form>

      <div
        className="row"
        style={{ gap: 10, marginTop: 18, flexWrap: 'wrap', alignItems: 'center' }}
      >
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          {saving ? 'Guardando…' : 'Guardar formas de pago'}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={saving}
          onClick={handleRestoreDefaults}
        >
          <RotateCcw size={14} /> Restaurar predeterminados
        </button>
      </div>

      {message && <p className="success-text" style={{ marginTop: 10 }}>{message}</p>}
      {error && <p className="error-text" style={{ marginTop: 10 }}>{error}</p>}
    </div>
  );
}
