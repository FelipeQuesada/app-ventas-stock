import { useEffect, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { PLAN_DEFINITIONS, buildWhatsAppUrl, normalizePlanId, normalizeWhatsAppPhone } from '@advance-coat/shared';
import {
  getCallableErrorMessage,
  listPlatformCheckoutLeads,
  type PlatformCheckoutLead,
} from '../../services/billing';

type Filter = 'all' | 'open' | 'converted';

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-AR');
}

function statusLabel(status: string): string {
  if (status === 'converted') return 'Pagó / convertido';
  if (status === 'abandoned') return 'Compra cancelada';
  if (status === 'pending_payment') return 'Pago pendiente';
  return status;
}

function contactMessage(lead: PlatformCheckoutLead): string {
  const name = lead.ownerName?.trim() || '';
  const plan = PLAN_DEFINITIONS[normalizePlanId(lead.planId)]?.name || lead.planId || 'Control+';
  const hello = name ? `Hola ${name},` : 'Hola,';
  if (lead.status === 'converted') {
    return `${hello} te escribo de Control+. Vi que activaste el plan ${plan}${
      lead.brandName ? ` para ${lead.brandName}` : ''
    }. ¿Pudiste entrar bien o necesitás una mano?`;
  }
  return `${hello} te escribo de Control+. Vi que empezaste a contratar el plan ${plan}${
    lead.brandName ? ` para ${lead.brandName}` : ''
  } y el pago no se terminó. ¿Querés que te ayude a completarlo?`;
}

export function PlatformClientsPage() {
  const [leads, setLeads] = useState<PlatformCheckoutLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const [q, setQ] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      setLeads(await listPlatformCheckoutLeads());
    } catch (err) {
      setError(getCallableErrorMessage(err, 'No se pudieron cargar los clientes'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return leads.filter((l) => {
      if (filter === 'open' && l.status === 'converted') return false;
      if (filter === 'converted' && l.status !== 'converted') return false;
      if (!query) return true;
      return (
        l.email.toLowerCase().includes(query) ||
        l.ownerName.toLowerCase().includes(query) ||
        l.brandName.toLowerCase().includes(query) ||
        (l.phone || '').includes(query)
      );
    });
  }, [leads, filter, q]);

  const openCount = leads.filter((l) => l.status !== 'converted').length;

  return (
    <div>
      <div className="admin-hero card" style={{ marginBottom: 20 }}>
        <div className="admin-hero-icon">
          <Users size={28} />
        </div>
        <div>
          <h2>Clientes Control+</h2>
          <p>
            Gente que empezó a contratar Pro/Empresa. Ideal para remarketing de carritos sin
            terminar.
          </p>
        </div>
      </div>

      <div className="row" style={{ gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'end' }}>
        <div className="field" style={{ margin: 0, minWidth: 220, flex: '1 1 220px' }}>
          <label htmlFor="clientSearch">Buscar</label>
          <input
            id="clientSearch"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Email, nombre, marca…"
          />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <span className="platform-filter-label">Filtro</span>
          <div className="platform-filter-chips" role="group" aria-label="Filtro de clientes">
            <button
              type="button"
              className={`platform-filter-chip ${filter === 'open' ? 'is-active' : ''}`}
              onClick={() => setFilter('open')}
            >
              Sin terminar
              <span className="platform-filter-count">{openCount}</span>
            </button>
            <button
              type="button"
              className={`platform-filter-chip ${filter === 'converted' ? 'is-active' : ''}`}
              onClick={() => setFilter('converted')}
            >
              Convertidos
            </button>
            <button
              type="button"
              className={`platform-filter-chip ${filter === 'all' ? 'is-active' : ''}`}
              onClick={() => setFilter('all')}
            >
              Todos
              <span className="platform-filter-count">{leads.length}</span>
            </button>
          </div>
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => void load()}>
          Recargar
        </button>
      </div>

      {error ? <p className="error-text">{error}</p> : null}
      {loading ? (
        <p className="muted">Cargando clientes…</p>
      ) : filtered.length === 0 ? (
        <div className="card">
          <p style={{ margin: 0 }}>No hay clientes con ese filtro.</p>
        </div>
      ) : (
        <div className="platform-brands-list">
          {filtered.map((l) => (
            <article key={l.id} className="card platform-brand-card">
              <div className="platform-brand-card-top">
                <div className="platform-brand-cell">
                  <span className="platform-brand-avatar" aria-hidden>
                    {(l.ownerName || l.email || '?').slice(0, 1).toUpperCase()}
                  </span>
                  <div className="platform-brand-card-title">
                    <strong>{l.ownerName || 'Sin nombre'}</strong>
                    <div className="muted platform-brand-meta">{l.email}</div>
                  </div>
                </div>
                <span className="admin-badge">{statusLabel(l.status)}</span>
              </div>
              <div className="platform-contact" style={{ marginTop: 10 }}>
                <span>
                  Marca: <strong>{l.brandName || '—'}</strong>
                </span>
                <span>
                  Plan: {PLAN_DEFINITIONS[normalizePlanId(l.planId)]?.name || l.planId || '—'}
                </span>
                {l.phone ? <span>{l.phone}</span> : null}
                {l.cuit ? <span>CUIT {l.cuit}</span> : null}
              </div>
              <div className="muted" style={{ marginTop: 8, fontSize: '0.85rem' }}>
                Creado: {formatDate(l.createdAt)}
                {l.abandonedAt ? ` · Canceló: ${formatDate(l.abandonedAt)}` : ''}
                {l.convertedAt ? ` · Pagó: ${formatDate(l.convertedAt)}` : ''}
              </div>
              {normalizeWhatsAppPhone(l.phone) ? (
                <p style={{ margin: '10px 0 0' }}>
                  <a
                    className="btn btn-secondary btn-sm"
                    href={buildWhatsAppUrl(l.phone, contactMessage(l))}
                    target="_blank"
                    rel="noreferrer"
                  >
                    WhatsApp
                  </a>
                </p>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
