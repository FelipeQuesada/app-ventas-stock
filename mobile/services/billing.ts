import { getFunctions, httpsCallable } from 'firebase/functions';
import type { PlanId } from '@advance-coat/shared';
import { app } from '@/lib/firebase';

function billingFunctions() {
  return getFunctions(app, 'southamerica-east1');
}

export function getCallableErrorMessage(err: unknown, fallback = 'Ocurrió un error'): string {
  const e = err as {
    message?: string;
    details?: unknown;
    customData?: { message?: string };
  };
  const msg = (e?.message || '').trim();
  if (msg && !/^internal$/i.test(msg) && !/functions\/internal/i.test(msg)) {
    return msg.replace(/^FirebaseError:\s*/i, '');
  }
  if (typeof e?.details === 'string' && e.details.trim()) return e.details.trim();
  if (typeof e?.customData?.message === 'string' && e.customData.message.trim()) {
    return e.customData.message.trim();
  }
  return fallback;
}

export async function fetchPublicPlansConfig(): Promise<{
  prices: { pro: number; enterprise: number };
}> {
  const fn = httpsCallable(billingFunctions(), 'getPublicPlansConfig');
  const res = await fn({});
  return res.data as { prices: { pro: number; enterprise: number } };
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
}): Promise<void> {
  const fn = httpsCallable(billingFunctions(), 'adminSetBrandBilling');
  await fn(input);
}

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
  billingExempt?: boolean;
  status?: string;
}): Promise<{ brandId: string; email: string; slug: string }> {
  const fn = httpsCallable(billingFunctions(), 'adminCreateBrand');
  const res = await fn(input);
  return res.data as { brandId: string; email: string; slug: string };
}

export type PlatformCheckoutLead = {
  id: string;
  email: string;
  ownerName: string;
  brandName: string;
  planId: string;
  phone: string | null;
  status: string;
  createdAt: string | null;
};

export async function listPlatformCheckoutLeads(): Promise<PlatformCheckoutLead[]> {
  const fn = httpsCallable(billingFunctions(), 'listPlatformCheckoutLeads');
  const res = await fn({});
  return ((res.data as { leads?: PlatformCheckoutLead[] })?.leads || []) as PlatformCheckoutLead[];
}
