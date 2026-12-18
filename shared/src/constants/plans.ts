/** Planes Control+ — fuente única de límites, features y precios públicos (ARS). */

export type PlanId = 'starter' | 'pro' | 'enterprise' | 'custom' | 'trial';

export interface PlanLimits {
  /** null = sin tope del plan */
  maxProducts: number | null;
  maxUsers: number;
  /**
   * Sucursales operativas dentro de la misma marca.
   * null = sin tope. Inicio = 1 (solo principal).
   */
  maxBranches: number | null;
  /** Días de historial de ventas visibles; null = ilimitado */
  historyDays: number | null;
  statistics: boolean;
  tiendanube: boolean;
  flex: boolean;
  presupuestos: boolean;
  multiPayment: boolean;
  telegram: boolean;
  /** Telegram con acompañamiento / setup asistido */
  telegramAssisted: boolean;
  cajaCentral: boolean;
  drafts: boolean;
  exports: boolean;
  employees: boolean;
  advancedReports: boolean;
  prioritySupport: boolean;
}

export interface PlanDefinition {
  id: PlanId;
  name: string;
  description: string;
  /** Precio mensual público en ARS. null = a consultar / sin cobro público */
  monthlyPriceArs: number | null;
  /** Si aparece en la landing / contratación self-serve */
  public: boolean;
  /** Si se puede contratar por Mercado Pago */
  billable: boolean;
  limits: PlanLimits;
}

/** Precio de catálogo (puede sobrescribirse desde Firestore platformConfig/plans). */
export const PLAN_CATALOG_PRICES_ARS: Record<'pro' | 'enterprise', number> = {
  pro: 25_000,
  enterprise: 65_000,
};

export const TRIAL_MONTHS = 3;
export const STARTER_MAX_PRODUCTS = 300;
export const TRIAL_WARNING_DAYS = [15, 7, 1] as const;
export const INACTIVITY_MONTHS = 3;
export const INACTIVITY_WARNING_DAYS = 15;

const STARTER_LIMITS: PlanLimits = {
  maxProducts: STARTER_MAX_PRODUCTS,
  maxUsers: 1,
  maxBranches: 1,
  historyDays: 30,
  statistics: false,
  tiendanube: false,
  flex: false,
  presupuestos: false,
  multiPayment: false,
  telegram: false,
  telegramAssisted: false,
  cajaCentral: false,
  drafts: false,
  exports: false,
  employees: false,
  advancedReports: false,
  prioritySupport: false,
};

const PRO_LIMITS: PlanLimits = {
  maxProducts: null,
  maxUsers: 5,
  maxBranches: 3,
  historyDays: null,
  statistics: true,
  tiendanube: false,
  flex: false,
  presupuestos: true,
  multiPayment: true,
  telegram: true,
  telegramAssisted: false,
  cajaCentral: true,
  drafts: true,
  exports: true,
  employees: true,
  advancedReports: false,
  prioritySupport: false,
};

const ENTERPRISE_LIMITS: PlanLimits = {
  ...PRO_LIMITS,
  maxUsers: 25,
  maxBranches: 10,
  flex: true,
  telegramAssisted: true,
  advancedReports: true,
  prioritySupport: true,
};

/** A medida: permisos base amplios; el superadmin puede ajustar por marca. */
const CUSTOM_LIMITS: PlanLimits = {
  ...ENTERPRISE_LIMITS,
  maxBranches: null,
};

export const PLAN_DEFINITIONS: Record<PlanId, PlanDefinition> = {
  starter: {
    id: 'starter',
    name: 'Inicio',
    description: 'Probá Control+ gratis durante 3 meses',
    monthlyPriceArs: 0,
    public: true,
    billable: false,
    limits: STARTER_LIMITS,
  },
  /** Alias legacy: se trata como Inicio en trial */
  trial: {
    id: 'trial',
    name: 'Inicio',
    description: 'Probá Control+ gratis durante 3 meses',
    monthlyPriceArs: 0,
    public: false,
    billable: false,
    limits: STARTER_LIMITS,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    description: 'Equipo, control y reportes',
    monthlyPriceArs: PLAN_CATALOG_PRICES_ARS.pro,
    public: true,
    billable: true,
    limits: PRO_LIMITS,
  },
  enterprise: {
    id: 'enterprise',
    name: 'Empresa',
    description: 'Más usuarios, Flex y soporte',
    monthlyPriceArs: PLAN_CATALOG_PRICES_ARS.enterprise,
    public: true,
    billable: true,
    limits: ENTERPRISE_LIMITS,
  },
  custom: {
    id: 'custom',
    name: 'A medida',
    description: 'Presupuesto e integraciones personalizadas',
    monthlyPriceArs: null,
    public: true,
    billable: false,
    limits: CUSTOM_LIMITS,
  },
};

/** Planes que se muestran en la landing / pricing */
export const PUBLIC_PLAN_ORDER: PlanId[] = ['starter', 'pro', 'enterprise', 'custom'];

export function normalizePlanId(planId: PlanId | string | undefined | null): PlanId {
  if (planId === 'trial') return 'starter';
  if (planId && planId in PLAN_DEFINITIONS) return planId as PlanId;
  return 'starter';
}

export function getPlanDefinition(planId: PlanId | string | undefined): PlanDefinition {
  const id = normalizePlanId(planId);
  return PLAN_DEFINITIONS[id];
}

export function getPlanLimits(planId: PlanId | string | undefined): PlanLimits {
  return getPlanDefinition(planId).limits;
}

export function getCatalogPriceArs(planId: PlanId | string | undefined): number | null {
  const id = normalizePlanId(planId);
  if (id === 'pro' || id === 'enterprise') return PLAN_CATALOG_PRICES_ARS[id];
  return PLAN_DEFINITIONS[id].monthlyPriceArs;
}

export function isPaidPlanId(planId: PlanId | string | undefined): boolean {
  const id = normalizePlanId(planId);
  return id === 'pro' || id === 'enterprise';
}
