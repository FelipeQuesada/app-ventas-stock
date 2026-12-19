import { collection, getDocs, orderBy, query, where, limit } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import type { BrandSubscriptionPayment, PlanId } from '@advance-coat/shared';
import { app, db } from '../lib/firebase';

function billingFunctions() {
  return getFunctions(app, 'southamerica-east1');
}

/** Extrae mensaje usable de errores de Cloud Functions (evita solo "INTERNAL"). */
export function getCallableErrorMessage(err: unknown, fallback = 'Ocurrió un error'): string {
  const e = err as {
    code?: string;
    message?: string;
    details?: unknown;
    customData?: { message?: string };
  };
  const msg = (e?.message || '').trim();
  if (msg && !/^internal$/i.test(msg) && !/functions\/internal/i.test(msg)) {
    // Firebase a veces prefija "FirebaseError: "
    return msg.replace(/^FirebaseError:\s*/i, '');
  }
  if (typeof e?.details === 'string' && e.details.trim()) return e.details.trim();
  if (typeof e?.customData?.message === 'string' && e.customData.message.trim()) {
    return e.customData.message.trim();
  }
  return fallback;
}

export async function fetchPublicPlansConfig(): Promise<{
  currency: 'ARS';
  prices: { pro: number; enterprise: number };
  trialMonths: number;
}> {
  const fn = httpsCallable(billingFunctions(), 'getPublicPlansConfig');
  const res = await fn({});
  return res.data as {
    currency: 'ARS';
    prices: { pro: number; enterprise: number };
    trialMonths: number;
  };
}

export async function startSubscriptionCheckout(input: {
  brandId: string;
  planId: 'pro' | 'enterprise';
  /** Con credenciales de prueba de MP, tiene que ser un email @testuser.com (cuenta comprador). */
  payerEmail?: string;
}): Promise<{
  ok: boolean;
  amount: number;
  currency: string;
  planId: string;
  preapprovalId: string;
  initPoint: string;
  sandbox: boolean;
  sandboxPayerEmail?: string;
  sandboxPayerPassword?: string;
  sandboxPayerNote?: string;
}> {
  const fn = httpsCallable(billingFunctions(), 'startBrandSubscriptionCheckout');
  const res = await fn(input);
  return res.data as {
    ok: boolean;
    amount: number;
    currency: string;
    planId: string;
    preapprovalId: string;
    initPoint: string;
    sandbox: boolean;
    sandboxPayerEmail?: string;
    sandboxPayerPassword?: string;
    sandboxPayerNote?: string;
  };
}

/** Checkout Pro/Empresa sin crear cuenta hasta que Mercado Pago confirme el pago. */
export async function startPaidCheckoutLead(input: {
  email: string;
  password: string;
  ownerName: string;
  brandName: string;
  planId: 'pro' | 'enterprise';
  phone?: string;
  cuit?: string;
}): Promise<{
  ok: boolean;
  leadId: string;
  amount: number;
  currency: string;
  planId: string;
  preapprovalId: string;
  initPoint: string;
  sandbox: boolean;
}> {
  const fn = httpsCallable(billingFunctions(), 'startPaidCheckoutLead');
  const res = await fn(input);
  return res.data as {
    ok: boolean;
    leadId: string;
    amount: number;
    currency: string;
    planId: string;
    preapprovalId: string;
    initPoint: string;
    sandbox: boolean;
  };
}

export async function getCheckoutLeadStatus(input: {
  leadId: string;
  markAbandoned?: boolean;
}): Promise<{
  status: 'paid' | 'pending' | 'cancelled' | 'missing';
  email?: string | null;
  brandId?: string | null;
}> {
  const fn = httpsCallable(billingFunctions(), 'getCheckoutLeadStatus');
  const res = await fn(input);
  return res.data as {
    status: 'paid' | 'pending' | 'cancelled' | 'missing';
    email?: string | null;
    brandId?: string | null;
  };
}

/** Texto visible en pantalla (no usar alert: el navegador lo bloquea tras awaits). */
export function formatSandboxCheckoutMessage(result: {
  sandbox?: boolean;
  sandboxPayerEmail?: string;
  sandboxPayerPassword?: string;
  sandboxPayerNote?: string;
}): string | null {
  if (!result.sandbox) return null;
  const lines = [
    'Modo prueba de Mercado Pago.',
    result.sandboxPayerNote ||
      'En el checkout tenés que iniciar sesión con el usuario de prueba, no con tu Gmail.',
    result.sandboxPayerEmail ? `Email: ${result.sandboxPayerEmail}` : '',
    result.sandboxPayerPassword ? `Clave: ${result.sandboxPayerPassword}` : '',
    'Después usá una tarjeta de prueba de Mercado Pago.',
  ].filter(Boolean);
  return lines.join('\n');
}

export async function cancelSubscription(brandId: string): Promise<void> {
  const fn = httpsCallable(billingFunctions(), 'cancelBrandSubscription');
  await fn({ brandId });
}

export async function verifyPlatformPricePin(pin: string): Promise<void> {
  const fn = httpsCallable(billingFunctions(), 'verifyPlatformPricePin');
  await fn({ pin });
}

export async function updatePlatformPrices(prices: {
  pro: number;
  enterprise: number;
  pin: string;
}): Promise<void> {
  const fn = httpsCallable(billingFunctions(), 'updatePlatformPlanPrices');
  await fn(prices);
}

export type PlatformSuperAdmin = {
  uid: string;
  name: string;
  email: string;
  active: boolean;
};

export async function listPlatformSuperAdmins(): Promise<PlatformSuperAdmin[]> {
  const fn = httpsCallable(billingFunctions(), 'listPlatformSuperAdmins');
  const res = await fn({});
  return ((res.data as { admins?: PlatformSuperAdmin[] }).admins || []) as PlatformSuperAdmin[];
}

export async function promotePlatformSuperAdmin(input: {
  email: string;
  password: string;
  name: string;
}): Promise<void> {
  const fn = httpsCallable(billingFunctions(), 'promotePlatformSuperAdmin');
  await fn(input);
}

export async function demotePlatformSuperAdmin(uid: string): Promise<void> {
  const fn = httpsCallable(billingFunctions(), 'demotePlatformSuperAdmin');
  await fn({ uid });
}

export async function adminSetBrandBilling(input: {
  brandId: string;
  planId?: PlanId | string;
  status?: string;
  billingExempt?: boolean;
  customAccess?: boolean;
  currentPeriodEndIso?: string | null;
  trialEndsAtIso?: string | null;
}): Promise<void> {
  const fn = httpsCallable(billingFunctions(), 'adminSetBrandBilling');
  await fn(input);
}

/** Borra la cuenta del usuario logueado (y desactiva la marca si es dueño). */
export async function deleteMyAccount(): Promise<void> {
  const fn = httpsCallable(billingFunctions(), 'deleteMyAccount');
  await fn({ confirm: 'ELIMINAR' });
}

/** Superadmin: elimina marca + usuarios Auth asociados. */
export async function adminDeleteBrand(brandId: string): Promise<{ deletedUsers: number }> {
  const fn = httpsCallable(billingFunctions(), 'adminDeleteBrand');
  const res = await fn({ brandId, confirm: 'ELIMINAR' });
  return res.data as { deletedUsers: number };
}

export async function adminCreateBrand(input: {
  brandName: string;
  ownerName: string;
  email: string;
  password: string;
  phone?: string;
  planId?: PlanId | string;
  status?: string;
  billingExempt?: boolean;
}): Promise<{ brandId: string; ownerUid: string; email: string; slug: string }> {
  const fn = httpsCallable(billingFunctions(), 'adminCreateBrand');
  const res = await fn(input);
  return res.data as { brandId: string; ownerUid: string; email: string; slug: string };
}

export type PlatformCheckoutLead = {
  id: string;
  email: string;
  ownerName: string;
  brandName: string;
  planId: string;
  phone: string | null;
  cuit: string | null;
  status: string;
  brandId: string | null;
  createdAt: string | null;
  abandonedAt: string | null;
  convertedAt: string | null;
  updatedAt: string | null;
};

export async function listPlatformCheckoutLeads(): Promise<PlatformCheckoutLead[]> {
  const fn = httpsCallable(billingFunctions(), 'listPlatformCheckoutLeads');
  const res = await fn({});
  return ((res.data as { leads?: PlatformCheckoutLead[] })?.leads || []) as PlatformCheckoutLead[];
}

export async function listBrandSubscriptionPayments(
  brandId: string
): Promise<BrandSubscriptionPayment[]> {
  const q = query(
    collection(db, 'subscriptionPayments'),
    where('brandId', '==', brandId),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        brandId: String(data.brandId || brandId),
        planId: (data.planId as PlanId) || 'pro',
        amount: Number(data.amount || 0),
        currency: 'ARS' as const,
        status: data.status,
        mpPaymentId: data.mpPaymentId,
        mpPreapprovalId: data.mpPreapprovalId,
        externalReference: data.externalReference,
        paidAt: data.paidAt?.toDate?.(),
        createdAt: data.createdAt?.toDate?.(),
      } as BrandSubscriptionPayment;
    });
  } catch {
    return [];
  }
}
