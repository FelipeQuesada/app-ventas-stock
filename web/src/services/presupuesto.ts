import { format, addDays, parseISO, isValid } from 'date-fns';
import {
  calculateDiscount,
  calculateSaleTotal,
  formatCurrency,
  type DiscountType,
  type Presupuesto,
  type PresupuestoItem,
} from '@advance-coat/shared';

export type { PresupuestoItem };

export interface PresupuestoData {
  date: string; // yyyy-MM-dd
  validUntil: string; // yyyy-MM-dd
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
  clientCuit?: string;
  items: PresupuestoItem[];
  notes?: string;
  signerName?: string;
  discountType?: DiscountType | null;
  discountValue?: number;
  discountAmount?: number;
  brandName?: string;
  brandLogoUrl?: string | null;
  brandWhatsapp?: string | null;
  brandEmail?: string | null;
  brandTagline?: string | null;
  brandPrimaryColor?: string | null;
  brandSecondaryColor?: string | null;
  /** Solo Advance puede usar logo/colores por defecto del tema Advance */
  useAdvanceDefaults?: boolean;
}

function toIsoDate(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return format(value, 'yyyy-MM-dd');
}

export function presupuestoToPdfData(p: Presupuesto): PresupuestoData {
  return {
    date: toIsoDate(p.date),
    validUntil: toIsoDate(p.validUntil),
    contactName: p.contactName,
    contactPhone: p.contactPhone,
    contactEmail: p.contactEmail,
    clientName: p.customer.name,
    clientPhone: p.customer.phone,
    clientEmail: p.customer.email || undefined,
    clientCuit: p.customer.cuit || undefined,
    items: p.items,
    notes: p.notes,
    signerName: p.contactName,
    discountType: p.discountType,
    discountValue: p.discountValue,
    discountAmount: p.discountAmount,
  };
}

const ADVANCE_THEME = {
  dark: '#2E6B8E',
  mid: '#5A93B5',
  light: '#84B1CE',
  soft: '#D6E8F2',
  text: '#1A1A2E',
};

const NEUTRAL_THEME = {
  dark: '#1E293B',
  mid: '#475569',
  light: '#94A3B8',
  soft: '#E2E8F0',
  text: '#1A1A2E',
};

function parseHexColor(value?: string | null): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(raw)) return raw.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toUpperCase();
  }
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const mix = (x: number, y: number) => Math.round(x + (y - x) * t);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(mix(ar, br))}${toHex(mix(ag, bg))}${toHex(mix(ab, bb))}`.toUpperCase();
}

function resolvePresupuestoTheme(
  primary?: string | null,
  secondary?: string | null,
  useAdvanceDefaults = false
) {
  const p = parseHexColor(primary);
  const s = parseHexColor(secondary);
  if (!p && !s) {
    return useAdvanceDefaults ? ADVANCE_THEME : NEUTRAL_THEME;
  }
  const dark = p || s || (useAdvanceDefaults ? ADVANCE_THEME.dark : NEUTRAL_THEME.dark);
  const mid = s || p || (useAdvanceDefaults ? ADVANCE_THEME.mid : NEUTRAL_THEME.mid);
  return {
    dark,
    mid,
    light: mixHex(mid, '#FFFFFF', 0.35),
    soft: mixHex(mid, '#FFFFFF', 0.72),
    text: '#1A1A2E',
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMoney(amount: number): string {
  return `${formatCurrency(amount)}-`;
}

function formatDisplayDate(iso: string): string {
  const d = parseISO(iso);
  if (!isValid(d)) return iso;
  return format(d, 'dd/MM/yyyy');
}

/** Nombre sugerido al guardar el PDF (también va en <title>). */
export function buildPresupuestoDocumentTitle(
  clientName?: string,
  brandName = 'Presupuesto'
): string {
  const clean = (clientName ?? '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const brand = brandName.trim() || 'Presupuesto';
  return clean ? `Presupuesto ${brand} ${clean}` : `Presupuesto ${brand}`;
}

export function defaultValidUntil(fromIso: string, days = 10): string {
  const d = parseISO(fromIso);
  if (!isValid(d)) return fromIso;
  return format(addDays(d, days), 'yyyy-MM-dd');
}

export function buildPresupuestoHtml(data: PresupuestoData): string {
  const subtotal = data.items.reduce((sum, item) => sum + item.subtotal, 0);
  const discountAmount =
    data.discountAmount ??
    calculateDiscount(subtotal, data.discountType ?? null, data.discountValue ?? 0);
  const total = calculateSaleTotal(subtotal, discountAmount);
  const discountLabel =
    data.discountType === 'percent'
      ? `Descuento (${data.discountValue ?? 0}%)`
      : 'Descuento';
  const brandName = (data.brandName ?? '').trim() || 'Presupuesto';
  const brandTagline = data.brandTagline?.trim() || '';
  const brandEmail = data.brandEmail?.trim() || '';
  const brandWhatsapp = data.brandWhatsapp?.trim() || '';
  const useAdvanceDefaults = data.useAdvanceDefaults === true;
  const theme = resolvePresupuestoTheme(
    data.brandPrimaryColor,
    data.brandSecondaryColor,
    useAdvanceDefaults
  );
  const logoUrl =
    data.brandLogoUrl?.trim() ||
    (useAdvanceDefaults
      ? typeof window !== 'undefined'
        ? `${window.location.origin}/logo-advance.png`
        : '/logo-advance.png'
      : '');
  const logoHtml = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(brandName)}" />`
    : '';

  const minRows = 8;
  const rowsHtml = Array.from({ length: Math.max(minRows, data.items.length) }, (_, index) => {
    const item = data.items[index];
    const stripe = index % 2 === 0 ? theme.soft : theme.light;
    if (!item) {
      return `<tr style="background:${stripe}"><td>&nbsp;</td><td></td><td></td><td></td></tr>`;
    }
    const asPacks = item.wholesaleMode === 'pack' && item.packQuantity != null && item.unitsPerPack;
    const qtyLabel = asPacks ? item.packQuantity : item.quantity;
    const priceLabel = asPacks ? item.unitPrice * (item.unitsPerPack ?? 1) : item.unitPrice;
    return `<tr style="background:${stripe}">
      <td>${escapeHtml(item.productName)}</td>
      <td style="text-align:center">${qtyLabel ?? item.quantity}</td>
      <td style="text-align:right">${escapeHtml(formatMoney(priceLabel))}</td>
      <td style="text-align:right">${escapeHtml(formatMoney(item.subtotal))}</td>
    </tr>`;
  }).join('');

  const defaultNotes = [
    'Los precios incluyen IVA.',
    'Condición de pago: Transferencia anticipada e inmediata, la confirmación del pedido y el pago debe estar dentro del periodo de validez del presupuesto.',
    'Envío: a cargo del cliente (Correo Argentino / transporte a convenir).',
    'Tiempo de despacho: 24 a 48 hs hábiles luego de la confirmación.',
    'Brindamos instructivos de uso del producto en forma de PDF, videos y audios. Pueden pedirlo una vez que se realice el pedido.',
    `Presupuesto válido del ${formatDisplayDate(data.date)} al ${formatDisplayDate(data.validUntil)}.`,
  ];

  const notesLines = (data.notes?.trim()
    ? data.notes
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    : defaultNotes
  )
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(buildPresupuestoDocumentTitle(data.clientName, brandName))}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Arial, Helvetica, sans-serif;
      color: ${theme.text};
      background: #fff;
    }
    .sheet { width: 100%; max-width: 780px; margin: 0 auto; }
    .header {
      display: flex;
      align-items: stretch;
      justify-content: space-between;
      background: ${theme.dark};
      color: #fff;
      min-height: 92px;
      clip-path: polygon(0 0, 100% 0, 100% 78%, 0 100%);
      padding: 18px 22px 28px;
    }
    .brand { display: flex; align-items: center; gap: 14px; }
    .brand img { width: 58px; height: 58px; object-fit: contain; background: #fff; border-radius: 10px; padding: 4px; }
    .brand h1 { margin: 0; font-size: 28px; letter-spacing: 1px; }
    .brand p { margin: 2px 0 0; font-size: 13px; opacity: 0.95; letter-spacing: 0.5px; }
    .date-box {
      align-self: center;
      background: #fff;
      color: ${theme.text};
      padding: 10px 14px;
      font-weight: 700;
      font-size: 14px;
      border-radius: 4px;
    }
    .contacts {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      padding: 18px 8px 12px;
      font-size: 13px;
      line-height: 1.45;
    }
    .contacts h3 {
      margin: 0 0 8px;
      font-size: 12px;
      letter-spacing: 0.6px;
      color: ${theme.dark};
    }
    .contacts p { margin: 0 0 4px; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      font-size: 13px;
    }
    thead th {
      background: ${theme.dark};
      color: #fff;
      padding: 10px 12px;
      text-align: left;
      font-size: 12px;
      letter-spacing: 0.5px;
    }
    tbody td {
      padding: 9px 12px;
      border: none;
      min-height: 28px;
    }
    .total-wrap {
      display: flex;
      justify-content: flex-end;
      margin-top: 10px;
    }
    .total-box {
      min-width: 260px;
      background: ${theme.soft};
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 12px 16px;
      color: ${theme.dark};
    }
    .total-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      font-size: 13px;
      font-weight: 600;
    }
    .total-row.final {
      margin-top: 4px;
      padding-top: 8px;
      border-top: 1px solid ${theme.light};
      font-size: 15px;
      font-weight: 700;
    }
    .total-row.discount {
      color: #b45309;
    }
    .details {
      display: grid;
      grid-template-columns: 1.4fr 0.8fr;
      gap: 20px;
      margin-top: 22px;
      padding: 0 4px;
    }
    .details h3 {
      margin: 0 0 8px;
      font-size: 13px;
      letter-spacing: 0.5px;
      color: ${theme.dark};
    }
    .details ul {
      margin: 0;
      padding-left: 18px;
      font-size: 11.5px;
      line-height: 1.5;
      color: #333;
    }
    .sign {
      text-align: center;
      padding-top: 18px;
    }
    .sign p { margin: 0 0 28px; font-size: 12px; color: #444; }
    .sign .name {
      font-family: "Segoe Script", "Brush Script MT", cursive;
      font-size: 28px;
      color: ${theme.dark};
    }
    .footer {
      margin-top: 28px;
      background: ${theme.dark};
      color: #fff;
      display: flex;
      justify-content: space-around;
      gap: 12px;
      flex-wrap: wrap;
      padding: 12px 16px;
      font-size: 11px;
      letter-spacing: 0.4px;
    }
    .footer span { white-space: nowrap; }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .sheet { max-width: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="brand">
        ${logoHtml}
        <div>
          <h1>${escapeHtml(brandName.toUpperCase())}</h1>
          ${brandTagline ? `<p>${escapeHtml(brandTagline)}</p>` : ''}
        </div>
      </div>
      <div class="date-box">FECHA: ${escapeHtml(formatDisplayDate(data.date))}</div>
    </div>

    <div class="contacts">
      <div>
        <h3>PERSONA DE CONTACTO</h3>
        <p><strong>${escapeHtml(data.contactName || '—')}</strong></p>
        <p>Teléfono: ${escapeHtml(data.contactPhone || '—')}</p>
        <p>Email: ${escapeHtml(data.contactEmail || '—')}</p>
      </div>
      <div>
        <h3>PARA</h3>
        <p><strong>${escapeHtml(data.clientName || '—')}</strong></p>
        ${data.clientCuit ? `<p>CUIT / CUIL: ${escapeHtml(data.clientCuit)}</p>` : ''}
        ${data.clientPhone ? `<p>Teléfono: ${escapeHtml(data.clientPhone)}</p>` : ''}
        ${data.clientEmail ? `<p>Email: ${escapeHtml(data.clientEmail)}</p>` : ''}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:46%">PRODUCTO</th>
          <th style="width:14%; text-align:center">CANTIDAD</th>
          <th style="width:20%; text-align:right">PRECIO</th>
          <th style="width:20%; text-align:right">TOTAL</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="total-wrap">
      <div class="total-box">
        ${
          discountAmount > 0
            ? `<div class="total-row"><span>Subtotal</span><span>${escapeHtml(formatMoney(subtotal))}</span></div>
        <div class="total-row discount"><span>${escapeHtml(discountLabel)}</span><span>-${escapeHtml(formatMoney(discountAmount))}</span></div>`
            : ''
        }
        <div class="total-row final">
          <span>TOTAL</span>
          <span>${escapeHtml(formatMoney(total))}</span>
        </div>
      </div>
    </div>

    <div class="details">
      <div>
        <h3>OTROS DETALLES</h3>
        <ul>${notesLines}</ul>
      </div>
      <div class="sign">
        <p>Ante cualquier duda estamos a su disposición</p>
        <div class="name">${escapeHtml(data.signerName || data.contactName || brandName)}</div>
      </div>
    </div>

    <div class="footer">
      ${brandEmail ? `<span>${escapeHtml(brandEmail.toUpperCase())}</span>` : ''}
      ${brandWhatsapp ? `<span>WhatsApp ${escapeHtml(brandWhatsapp)}</span>` : ''}
      <span>${escapeHtml(brandName.toUpperCase())}</span>
    </div>
  </div>
</body>
</html>`;
}
