import {
  TRIAL_MONTHS,
  TRIAL_WARNING_DAYS,
  getPlanLimits,
  normalizePlanId,
  type PlanId,
  type PlanLimits,
} from '../constants/plans';
import type { Brand, BrandStatus, SubscriptionBillingStatus } from '../types/index';

/** Suma N meses calendario. Si el día no existe en el mes destino, usa el último día. */
export function addCalendarMonths(from: Date, months: number): Date {
  const year = from.getFullYear();
  const month = from.getMonth();
  const day = from.getDate();
  const target = new Date(year, month + months, 1, 12, 0, 0, 0);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target;
}

export function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0));
}

export function daysBetween(from: Date, to: Date): number {
  const a = startOfUtcDay(from).getTime();
  const b = startOfUtcDay(to).getTime();
  return Math.ceil((b - a) / (24 * 60 * 60 * 1000));
}

export function computeTrialEnd(trialStartedAt: Date, months = TRIAL_MONTHS): Date {
  return addCalendarMonths(trialStartedAt, months);
}

export type EntitlementMode = 'full' | 'read_only' | 'blocked';

export interface BrandEntitlement {
  mode: EntitlementMode;
  planId: PlanId;
  limits: PlanLimits;
  /** Puede operar (ventas, stock, etc.) */
  canWrite: boolean;
  /** Marca con acceso personalizado / legacy (no aplica precios públicos) */
  billingExempt: boolean;
  trialEndsAt: Date | null;
  paidPeriodEndsAt: Date | null;
  daysRemaining: number | null;
  warningLevel: (typeof TRIAL_WARNING_DAYS)[number] | null;
  reason: string;
}

function asDate(value: Date | undefined | null): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Evalúa acceso operativo a partir del doc Brand + reloj del servidor/cliente.
 * Preferir reloj de servidor en Cloud Functions.
 */
export function evaluateBrandEntitlement(
  brand: Pick<
    Brand,
    | 'planId'
    | 'status'
    | 'billingExempt'
    | 'customAccess'
    | 'trialStartedAt'
    | 'trialEndsAt'
    | 'planExpiresAt'
    | 'currentPeriodEnd'
    | 'subscriptionStatus'
  >,
  now: Date = new Date()
): BrandEntitlement {
  const planId = normalizePlanId(brand.planId);
  const limits = getPlanLimits(planId);
  const billingExempt = brand.billingExempt === true || brand.customAccess === true;
  const trialEndsAt =
    asDate(brand.trialEndsAt) ||
    (asDate(brand.trialStartedAt) ? computeTrialEnd(asDate(brand.trialStartedAt)!) : null);
  const paidPeriodEndsAt = asDate(brand.currentPeriodEnd) || asDate(brand.planExpiresAt);

  if (brand.status === 'suspended' || brand.status === 'inactive') {
    return {
      mode: 'blocked',
      planId,
      limits,
      canWrite: false,
      billingExempt,
      trialEndsAt,
      paidPeriodEndsAt,
      daysRemaining: null,
      warningLevel: null,
      reason: brand.status === 'inactive' ? 'Cuenta inactiva por falta de uso' : 'Cuenta suspendida',
    };
  }

  if (billingExempt) {
    return {
      mode: 'full',
      planId,
      limits,
      canWrite: true,
      billingExempt: true,
      trialEndsAt,
      paidPeriodEndsAt,
      daysRemaining: null,
      warningLevel: null,
      reason: 'Acceso personalizado',
    };
  }

  // Período pago vigente
  if (paidPeriodEndsAt && paidPeriodEndsAt.getTime() >= now.getTime()) {
    const daysRemaining = Math.max(0, daysBetween(now, paidPeriodEndsAt));
    return {
      mode: 'full',
      planId,
      limits,
      canWrite: true,
      billingExempt: false,
      trialEndsAt,
      paidPeriodEndsAt,
      daysRemaining,
      warningLevel: pickWarning(daysRemaining),
      reason: 'Suscripción vigente',
    };
  }

  // Trial vigente (Inicio)
  if (
    (brand.status === 'trial' || planId === 'starter') &&
    trialEndsAt &&
    trialEndsAt.getTime() >= now.getTime() &&
    !paidPeriodEndsAt
  ) {
    const daysRemaining = Math.max(0, daysBetween(now, trialEndsAt));
    return {
      mode: 'full',
      planId: 'starter',
      limits: getPlanLimits('starter'),
      canWrite: true,
      billingExempt: false,
      trialEndsAt,
      paidPeriodEndsAt: null,
      daysRemaining,
      warningLevel: pickWarning(daysRemaining),
      reason: 'Prueba gratuita vigente',
    };
  }

  // Trial sin fechas (legacy mal migrado): si status trial, dar gracia solo lectura no — mejor read_only
  if (brand.status === 'read_only' || brand.status === 'past_due') {
    return {
      mode: 'read_only',
      planId,
      limits,
      canWrite: false,
      billingExempt: false,
      trialEndsAt,
      paidPeriodEndsAt,
      daysRemaining: 0,
      warningLevel: null,
      reason:
        brand.status === 'past_due'
          ? 'Pago pendiente o rechazado; período abonado finalizado'
          : 'Prueba o período abonado finalizado',
    };
  }

  // Trial/pago vencido
  if (trialEndsAt && trialEndsAt.getTime() < now.getTime()) {
    return {
      mode: 'read_only',
      planId,
      limits: getPlanLimits('starter'),
      canWrite: false,
      billingExempt: false,
      trialEndsAt,
      paidPeriodEndsAt,
      daysRemaining: 0,
      warningLevel: null,
      reason: 'La prueba gratuita finalizó',
    };
  }

  if (paidPeriodEndsAt && paidPeriodEndsAt.getTime() < now.getTime()) {
    return {
      mode: 'read_only',
      planId,
      limits,
      canWrite: false,
      billingExempt: false,
      trialEndsAt,
      paidPeriodEndsAt,
      daysRemaining: 0,
      warningLevel: null,
      reason: 'El período abonado finalizó',
    };
  }

  // Activo sin vencimiento explícito (legacy pagado / advance / pre-migración)
  if (
    brand.status === 'active' &&
    (planId === 'pro' || planId === 'enterprise' || planId === 'custom' || planId === 'starter')
  ) {
    return {
      mode: 'full',
      planId,
      limits,
      canWrite: true,
      billingExempt: false,
      trialEndsAt,
      paidPeriodEndsAt,
      daysRemaining: null,
      warningLevel: null,
      reason: 'Plan activo',
    };
  }

  // Trial sin fecha cargada todavía: no bloquear hasta migrar
  if (brand.status === 'trial') {
    return {
      mode: 'full',
      planId: 'starter',
      limits: getPlanLimits('starter'),
      canWrite: true,
      billingExempt: false,
      trialEndsAt,
      paidPeriodEndsAt,
      daysRemaining: null,
      warningLevel: null,
      reason: 'Prueba gratuita',
    };
  }

  return {
    mode: 'read_only',
    planId,
    limits: getPlanLimits('starter'),
    canWrite: false,
    billingExempt: false,
    trialEndsAt,
    paidPeriodEndsAt,
    daysRemaining: 0,
    warningLevel: null,
    reason: 'Sin suscripción vigente',
  };
}

function pickWarning(daysRemaining: number): (typeof TRIAL_WARNING_DAYS)[number] | null {
  for (const d of TRIAL_WARNING_DAYS) {
    if (daysRemaining === d) return d;
  }
  if (daysRemaining <= 15 && daysRemaining > 7) return 15;
  if (daysRemaining <= 7 && daysRemaining > 1) return 7;
  if (daysRemaining === 1) return 1;
  return null;
}

export function canCreateProduct(
  entitlement: BrandEntitlement,
  currentProductCount: number
): { ok: boolean; message?: string } {
  if (!entitlement.canWrite) {
    return { ok: false, message: 'Tu plan está en modo consulta. Contratá un plan para agregar productos.' };
  }
  const max = entitlement.limits.maxProducts;
  if (max != null && currentProductCount >= max) {
    return {
      ok: false,
      message: `Alcanzaste el límite de ${max} productos del plan Inicio. Pasá a Pro para agregar más.`,
    };
  }
  return { ok: true };
}

export function canInviteOrActivateUser(
  entitlement: BrandEntitlement,
  activeAndPendingCount: number
): { ok: boolean; message?: string } {
  if (!entitlement.canWrite) {
    return { ok: false, message: 'Tu plan está en modo consulta. No podés sumar usuarios.' };
  }
  if (!entitlement.limits.employees && activeAndPendingCount >= 1) {
    return {
      ok: false,
      message: 'El plan Inicio solo incluye al dueño. Pasá a Pro para sumar empleados.',
    };
  }
  const max = entitlement.limits.maxUsers;
  if (activeAndPendingCount >= max) {
    return {
      ok: false,
      message: `Alcanzaste el máximo de ${max} usuarios de tu plan.`,
    };
  }
  return { ok: true };
}

export function canCreateBranch(
  entitlement: BrandEntitlement,
  currentBranchCount: number
): { ok: boolean; message?: string } {
  if (!entitlement.canWrite) {
    return { ok: false, message: 'Tu plan está en modo consulta. No podés crear sucursales.' };
  }
  const max = entitlement.limits.maxBranches;
  if (max != null && currentBranchCount >= max) {
    return {
      ok: false,
      message:
        max <= 1
          ? 'El plan Inicio incluye una sola sucursal. Pasá a Pro para sumar locales.'
          : `Alcanzaste el máximo de ${max} sucursales de tu plan.`,
    };
  }
  return { ok: true };
}

export function resolveBrandStatusAfterEvaluation(
  entitlement: BrandEntitlement
): BrandStatus {
  if (entitlement.mode === 'blocked') return 'suspended';
  if (entitlement.mode === 'read_only') return 'read_only';
  if (entitlement.reason.includes('Prueba')) return 'trial';
  return 'active';
}

export function mapSubscriptionBillingLabel(status: SubscriptionBillingStatus | undefined): string {
  switch (status) {
    case 'trialing':
      return 'Prueba gratuita';
    case 'active':
      return 'Activa';
    case 'past_due':
      return 'Pago pendiente';
    case 'cancelled':
      return 'Cancelada';
    case 'paused':
      return 'Pausada';
    case 'expired':
      return 'Vencida';
    default:
      return 'Sin suscripción';
  }
}
