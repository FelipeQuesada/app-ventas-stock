/** Espejo mínimo de shared/plans + subscription (functions no está en el workspace). */

export type PlanId = 'starter' | 'pro' | 'enterprise' | 'custom' | 'trial';

export const PLAN_CATALOG_PRICES_ARS = {
  pro: 25_000,
  enterprise: 65_000,
} as const;

export const TRIAL_MONTHS = 3;

export function normalizePlanId(planId: string | undefined | null): PlanId {
  if (planId === 'trial') return 'starter';
  if (planId === 'starter' || planId === 'pro' || planId === 'enterprise' || planId === 'custom') {
    return planId;
  }
  return 'starter';
}

export function addCalendarMonths(from: Date, months: number): Date {
  const year = from.getFullYear();
  const month = from.getMonth();
  const day = from.getDate();
  const target = new Date(year, month + months, 1, 12, 0, 0, 0);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target;
}

export function computeTrialEnd(trialStartedAt: Date, months = TRIAL_MONTHS): Date {
  return addCalendarMonths(trialStartedAt, months);
}

export function planDisplayName(planId: string): string {
  switch (normalizePlanId(planId)) {
    case 'pro':
      return 'Pro';
    case 'enterprise':
      return 'Empresa';
    case 'custom':
      return 'A medida';
    default:
      return 'Inicio';
  }
}
