import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import {
  formatCurrency,
  formatShortDate,
  calculateCajaTotal,
  calculateCajaGanancia,
  calculateCambioCierre,
} from '@advance-coat/shared';
import {
  getCajaByDate,
  getCashTotalForDate,
  parseCajaId,
  saveCaja,
} from '../services/caja';
import { getSalesForDay } from '../services/sales';
import { useAuth } from '../context/AuthContext';
import { useBrandSellers } from '../hooks/useBrandSellers';

export function CajaEditPage() {
  const { date: dateParam } = useParams();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { sellers } = useBrandSellers();
  const date = dateParam ? parseCajaId(dateParam) : null;

  const [cajaCambio, setCajaCambio] = useState('');
  const [totalGuardado, setTotalGuardado] = useState('');
  const [closedByName, setClosedByName] = useState('');
  const [cashSales, setCashSales] = useState(0);
  const [isNew, setIsNew] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!date) {
      setError('Fecha inválida');
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [existing, sales] = await Promise.all([getCajaByDate(date), getSalesForDay(date)]);
        if (!cancelled) {
          setCashSales(getCashTotalForDate(sales, date));
          if (!existing || existing.entryType === 'retiro') {
            setIsNew(true);
            setCajaCambio('0');
            setTotalGuardado('0');
            setClosedByName('');
          } else {
            setIsNew(false);
            setCajaCambio(String(existing.cajaCambio));
            setTotalGuardado(String(existing.totalGuardado));
            setClosedByName(existing.closedByName ?? '');
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dateParam]);

  const cambioNum = Number(cajaCambio) || 0;
  const totalNum = calculateCajaTotal(cashSales, cambioNum);
  const guardadoNum = Number(totalGuardado) || 0;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!date || !user) return;
    const closer = closedByName || profile?.name || sellers[0] || 'Sin nombre';
    setSaving(true);
    try {
      const saved = await saveCaja({
        date,
        cajaCambio: cambioNum,
        cajaTotal: totalNum,
        totalGuardado: guardadoNum,
        depositoCentral: isNew ? guardadoNum : 0,
        closedByName: closer,
        updatedBy: user.uid,
        updatedByName: profile?.name,
      });
      if (saved.centralDepositFailed) {
        window.alert(
          'El cierre quedó registrado, pero no se pudo sumar el dinero a la caja central.'
        );
      }
      navigate('/caja/list');
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="loading-screen">Cargando…</div>;
  if (!date || error) {
    return (
      <div className="empty-state card">
        <h3>{error || 'Error'}</h3>
        <Link to="/caja/list" className="btn btn-ghost">
          Volver
        </Link>
      </div>
    );
  }

  return (
    <div className="caja-page">
      <Link to="/caja/list" className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }}>
        <ArrowLeft size={14} /> Volver
      </Link>
      <h3>
        {isNew ? 'Crear caja' : 'Editar caja'} · {formatShortDate(date)}
      </h3>
      {isNew ? (
        <p className="muted" style={{ marginTop: 6 }}>
          No había cierre para este día. Al guardar se deposita el total guardado en caja central.
          Si también hubo retiro, usá{' '}
          <Link to={`/caja/register?date=${dateParam}`}>Registrar día faltante</Link>.
        </p>
      ) : null}

      <form className="card" onSubmit={(e) => void handleSave(e)} style={{ marginTop: 16 }}>
        <div className="field">
          <label>Caja cambio</label>
          <input
            type="number"
            value={cajaCambio}
            onChange={(e) => setCajaCambio(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label>Caja total</label>
          <input type="number" value={totalNum} readOnly disabled />
          <p className="hint" style={{ marginTop: 6 }}>
            Ventas efectivo ({formatCurrency(cashSales)}) + cambio ({formatCurrency(cambioNum)}) —
            no se puede editar
          </p>
        </div>
        <div className="field">
          <label>Total guardado (transferido ese día)</label>
          <input
            type="number"
            value={totalGuardado}
            onChange={(e) => setTotalGuardado(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label>Quién cierra</label>
          <select
            className="select-input"
            value={closedByName}
            onChange={(e) => setClosedByName(e.target.value)}
            required
          >
            <option value="">Seleccioná…</option>
            {sellers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <p className="muted">
          Ganancia: {formatCurrency(calculateCajaGanancia(totalNum, cambioNum))} · Cierre:{' '}
          {formatCurrency(calculateCambioCierre(totalNum, guardadoNum))}
        </p>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </form>
    </div>
  );
}
