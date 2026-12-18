import { logger } from 'firebase-functions';

const MP_API = 'https://api.mercadopago.com';

export type MpPreapproval = {
  id: string;
  status?: string;
  init_point?: string;
  sandbox_init_point?: string;
  external_reference?: string;
  preapproval_plan_id?: string;
  payer_id?: number;
  next_payment_date?: string;
  auto_recurring?: {
    frequency?: number;
    frequency_type?: string;
    transaction_amount?: number;
    currency_id?: string;
  };
  reason?: string;
};

export type MpPayment = {
  id: number | string;
  status?: string;
  status_detail?: string;
  transaction_amount?: number;
  currency_id?: string;
  external_reference?: string;
  date_approved?: string;
  metadata?: Record<string, unknown>;
  point_of_interaction?: {
    transaction_data?: { subscription_id?: string };
  };
};

async function mpFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${MP_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    logger.error('Mercado Pago API error', { path, status: res.status, body });
    const detail =
      body && typeof body === 'object' && body !== null && 'message' in body
        ? String((body as { message?: unknown }).message || '')
        : typeof body === 'string'
          ? body
          : JSON.stringify(body);
    const err = new Error(
      `Mercado Pago ${res.status}: ${detail || res.statusText || 'error'}`
    ) as Error & { status?: number; mpBody?: unknown };
    err.status = res.status;
    err.mpBody = body;
    throw err;
  }
  return body as T;
}

/** Mensaje legible para el cliente (callable). */
export function mercadopagoUserMessage(err: unknown): string {
  const status = (err as { status?: number })?.status;
  const raw = err instanceof Error ? err.message : String(err);
  if (status === 401 || /Mercado Pago 401/i.test(raw)) {
    return (
      'Mercado Pago rechazó el Access Token (401). En Developers → Tu aplicación → Credenciales, ' +
      'copiá el Access Token de prueba (TEST-…) o producción y actualizá el secreto MP_ACCESS_TOKEN.'
    );
  }
  if (/both payer and collector must be real or test/i.test(raw)) {
    return (
      'En modo prueba, el pagador también tiene que ser un usuario de prueba de Mercado Pago ' +
      '(no un Gmail real). La app puede crear uno automáticamente; reintentá contratar.'
    );
  }
  if (status === 400 || /Mercado Pago 400/i.test(raw)) {
    return `Mercado Pago rechazó la suscripción: ${raw.replace(/^Mercado Pago \d+:\s*/i, '')}`;
  }
  if (/Mercado Pago \d+/i.test(raw)) {
    return raw;
  }
  return 'No se pudo crear el checkout en Mercado Pago. Reintentá en unos minutos.';
}

/**
 * Credenciales de prueba clásicas empiezan con TEST-.
 * Las nuevas de Applications también usan APP_USR- (igual que prod): no alcanza el prefijo.
 */
export function isSandboxToken(accessToken: string): boolean {
  const t = accessToken.trim();
  return t.startsWith('TEST-') || t.startsWith('TEST_');
}

export function isPayerCollectorMismatch(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return /both payer and collector must be real or test/i.test(raw);
}

/** Emails de usuarios de prueba de MP (panel Developers o API). */
export function isMpTestPayerEmail(email: string): boolean {
  const e = email.trim().toLowerCase();
  return (
    e.endsWith('@testuser.com') ||
    e.includes('@testuser.') ||
    /^test_user_/i.test(e) ||
    e.endsWith('@mailinator.com')
  );
}

export type MpTestUser = {
  id: number | string;
  email: string;
  password?: string;
};

function mapMpTestUser(body: {
  id?: number | string;
  email?: string;
  password?: string;
}): MpTestUser {
  const email = String(body.email || '').trim();
  if (!email) {
    throw new Error('Mercado Pago no devolvió email de usuario de prueba.');
  }
  return {
    id: body.id ?? '',
    email,
    password: body.password ? String(body.password) : undefined,
  };
}

/** Crea un comprador de prueba (MLA). Prueba endpoints nuevos y legacy. */
export async function createMpTestUser(accessToken: string): Promise<MpTestUser> {
  try {
    const body = await mpFetch<{
      id?: number | string;
      email?: string;
      password?: string;
    }>(accessToken, '/users/test', {
      method: 'POST',
      body: JSON.stringify({ site_id: 'MLA', description: 'Control+ sandbox buyer' }),
    });
    return mapMpTestUser(body);
  } catch (err) {
    logger.warn('POST /users/test falló; reintento legacy /users/test_user', err);
    const body = await mpFetch<{
      id?: number | string;
      email?: string;
      password?: string;
    }>(accessToken, '/users/test_user', {
      method: 'POST',
      body: JSON.stringify({ site_id: 'MLA' }),
    });
    return mapMpTestUser(body);
  }
}

/**
 * Crea una suscripción pendiente (sin plan asociado) y devuelve el init_point.
 * El monto se toma de la config del servidor (nunca del cliente).
 */
export async function createPendingPreapproval(input: {
  accessToken: string;
  reason: string;
  externalReference: string;
  payerEmail: string;
  amount: number;
  currencyId?: string;
  backUrl: string;
  notificationUrl?: string;
}): Promise<MpPreapproval> {
  // reason máx. 60 caracteres según docs MP
  const reason = input.reason.trim().slice(0, 60);
  const payload: Record<string, unknown> = {
    reason,
    external_reference: input.externalReference.slice(0, 255),
    payer_email: input.payerEmail,
    auto_recurring: {
      frequency: 1,
      frequency_type: 'months',
      transaction_amount: input.amount,
      currency_id: input.currencyId || 'ARS',
    },
    back_url: input.backUrl,
    status: 'pending',
  };
  // No enviar notification_url: las suscripciones usan webhooks de la app en Developers.
  void input.notificationUrl;
  return mpFetch<MpPreapproval>(input.accessToken, '/preapproval', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getPreapproval(
  accessToken: string,
  preapprovalId: string
): Promise<MpPreapproval> {
  return mpFetch<MpPreapproval>(accessToken, `/preapproval/${encodeURIComponent(preapprovalId)}`);
}

export async function updatePreapprovalStatus(
  accessToken: string,
  preapprovalId: string,
  status: 'cancelled' | 'paused' | 'authorized'
): Promise<MpPreapproval> {
  return mpFetch<MpPreapproval>(accessToken, `/preapproval/${encodeURIComponent(preapprovalId)}`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });
}

export async function getPayment(accessToken: string, paymentId: string): Promise<MpPayment> {
  return mpFetch<MpPayment>(accessToken, `/v1/payments/${encodeURIComponent(paymentId)}`);
}

export type ParsedExternalReference =
  | { kind: 'brand'; brandId: string; planId: string }
  | { kind: 'lead'; leadId: string; planId: string };

export function parseExternalReference(
  ref: string | undefined | null
): ParsedExternalReference | null {
  if (!ref) return null;
  // formato: brandId|planId  ó  lead_{id}|planId  (también : como separador legacy)
  const parts = ref.includes('|') ? ref.split('|') : ref.split(':');
  if (parts.length < 2) return null;
  const left = parts[0]?.trim();
  const planId = parts[1]?.trim();
  if (!left || !planId) return null;
  if (left.startsWith('lead_')) {
    const leadId = left.slice('lead_'.length).trim();
    if (!leadId) return null;
    return { kind: 'lead', leadId, planId };
  }
  return { kind: 'brand', brandId: left, planId };
}

export function amountsMatch(
  paid: number | undefined,
  expected: number,
  tolerance = 1
): boolean {
  if (typeof paid !== 'number' || !Number.isFinite(paid)) return false;
  return Math.abs(paid - expected) <= tolerance;
}
