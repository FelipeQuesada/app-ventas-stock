import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import {
  PLAN_CATALOG_PRICES_ARS,
  TRIAL_MONTHS,
  addCalendarMonths,
  computeTrialEnd,
  normalizePlanId,
  type PlanId,
} from './sharedPlans';

const PLANS_CONFIG_PATH = 'platformConfig/plans';

export type PlansConfig = {
  currency: 'ARS';
  prices: { pro: number; enterprise: number };
  mpPreapprovalPlanIds?: { pro?: string; enterprise?: string };
};

export function defaultPlansConfig(): PlansConfig {
  return {
    currency: 'ARS',
    prices: {
      pro: PLAN_CATALOG_PRICES_ARS.pro,
      enterprise: PLAN_CATALOG_PRICES_ARS.enterprise,
    },
  };
}

export async function loadPlansConfig(): Promise<PlansConfig> {
  const snap = await getFirestore().doc(PLANS_CONFIG_PATH).get();
  if (!snap.exists) return defaultPlansConfig();
  const data = snap.data() || {};
  const base = defaultPlansConfig();
  const prices = data.prices || {};
  return {
    currency: 'ARS',
    prices: {
      pro: Number(prices.pro) > 0 ? Number(prices.pro) : base.prices.pro,
      enterprise:
        Number(prices.enterprise) > 0 ? Number(prices.enterprise) : base.prices.enterprise,
    },
    mpPreapprovalPlanIds: data.mpPreapprovalPlanIds || undefined,
  };
}

export async function ensurePlansConfigDoc(): Promise<PlansConfig> {
  const db = getFirestore();
  const ref = db.doc(PLANS_CONFIG_PATH);
  const snap = await ref.get();
  if (snap.exists) return loadPlansConfig();
  const cfg = defaultPlansConfig();
  await ref.set({
    ...cfg,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return cfg;
}

export function priceForPlan(config: PlansConfig, planId: string): number | null {
  const id = normalizePlanId(planId);
  if (id === 'pro') return config.prices.pro;
  if (id === 'enterprise') return config.prices.enterprise;
  return null;
}

export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === 'object' && value && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  const d = new Date(value as string);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function buildTrialFields(now = new Date()) {
  const trialStartedAt = Timestamp.fromDate(now);
  const trialEndsAt = Timestamp.fromDate(computeTrialEnd(now, TRIAL_MONTHS));
  return {
    planId: 'starter' as const,
    status: 'trial' as const,
    subscriptionStatus: 'trialing' as const,
    trialStartedAt,
    trialEndsAt,
    planExpiresAt: trialEndsAt,
  };
}

export async function applyApprovedSubscriptionPayment(input: {
  brandId: string;
  planId: PlanId | string;
  amount: number;
  currency: string;
  mpPaymentId: string;
  mpPreapprovalId?: string;
  externalReference?: string;
  paidAt?: Date;
}): Promise<{ ok: boolean; duplicate?: boolean }> {
  const db = getFirestore();
  const paymentRef = db.collection('subscriptionPayments').doc(String(input.mpPaymentId));
  const brandRef = db.collection('brands').doc(input.brandId);

  return db.runTransaction(async (tx) => {
    const existing = await tx.get(paymentRef);
    if (existing.exists) {
      return { ok: true, duplicate: true };
    }

    const brandSnap = await tx.get(brandRef);
    if (!brandSnap.exists) {
      throw new Error(`Brand ${input.brandId} not found`);
    }

    const paidAt = input.paidAt || new Date();
    const periodEnd = addCalendarMonths(paidAt, 1);
    const planId = normalizePlanId(input.planId);

    tx.set(paymentRef, {
      brandId: input.brandId,
      planId,
      amount: input.amount,
      currency: input.currency || 'ARS',
      status: 'approved',
      mpPaymentId: String(input.mpPaymentId),
      mpPreapprovalId: input.mpPreapprovalId || null,
      externalReference: input.externalReference || null,
      paidAt: Timestamp.fromDate(paidAt),
      createdAt: FieldValue.serverTimestamp(),
    });

    const brandUpdate: Record<string, unknown> = {
      planId,
      status: 'active',
      subscriptionStatus: 'active',
      currentPeriodStart: Timestamp.fromDate(paidAt),
      currentPeriodEnd: Timestamp.fromDate(periodEnd),
      planExpiresAt: Timestamp.fromDate(periodEnd),
      updatedAt: FieldValue.serverTimestamp(),
      lastActivityAt: FieldValue.serverTimestamp(),
    };
    if (input.mpPreapprovalId) {
      brandUpdate.mpPreapprovalId = input.mpPreapprovalId;
    }

    tx.update(brandRef, brandUpdate);
    logger.info('subscription payment applied', {
      brandId: input.brandId,
      planId,
      mpPaymentId: input.mpPaymentId,
    });
    return { ok: true, duplicate: false };
  });
}

export async function markBrandReadOnlyIfExpired(brandId: string, now = new Date()): Promise<boolean> {
  const db = getFirestore();
  const ref = db.collection('brands').doc(brandId);
  const snap = await ref.get();
  if (!snap.exists) return false;
  const data = snap.data() || {};
  if (data.billingExempt === true || data.customAccess === true) return false;
  if (data.status === 'suspended' || data.status === 'inactive') return false;

  const periodEnd = toDate(data.currentPeriodEnd) || toDate(data.planExpiresAt);
  const trialEnd = toDate(data.trialEndsAt);
  const end = periodEnd || trialEnd;
  if (!end || end.getTime() >= now.getTime()) return false;

  await ref.update({
    status: 'read_only',
    subscriptionStatus: data.subscriptionStatus === 'cancelled' ? 'cancelled' : 'expired',
    updatedAt: FieldValue.serverTimestamp(),
  });
  return true;
}
