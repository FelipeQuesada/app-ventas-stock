import type { BrandPaymentMethod, PaymentMethod, Sale, SalePaymentSplit } from '../types/index';
import { formatCurrency } from '../utils/format';
import { getPlanLimits } from './plans';
import { isAdvanceBrand } from './sellers';

export type PaymentMethodOption = {
  value: PaymentMethod;
  label: string;
  icon: string;
  alias?: string;
};

/** Catálogo Advance (transferencias nominadas + medios estándar) */
export const ADVANCE_PAYMENT_METHODS: PaymentMethodOption[] = [
  { value: 'transferencia_feli', label: 'Transferencia Feli', icon: 'account-balance', alias: 'feliquesada' },
  { value: 'transferencia_mateo', label: 'Transferencia Mateo', icon: 'account-balance', alias: 'matequesada' },
  { value: 'transferencia_paula', label: 'Transferencia Paula', icon: 'account-balance', alias: 'Paularuben.mp' },
  { value: 'efectivo', label: 'Efectivo', icon: 'payments' },
  { value: 'debito', label: 'Débito', icon: 'credit-card' },
  { value: 'credito', label: 'Crédito', icon: 'credit-card' },
  { value: 'qr', label: 'QR', icon: 'qr-code' },
];

/** Medios que una marca Pro+ puede habilitar */
export const STANDARD_PAYMENT_METHODS: PaymentMethodOption[] = [
  { value: 'transferencia', label: 'Transferencia', icon: 'account-balance' },
  { value: 'efectivo', label: 'Efectivo', icon: 'payments' },
  { value: 'debito', label: 'Débito', icon: 'credit-card' },
  { value: 'credito', label: 'Crédito', icon: 'credit-card' },
  { value: 'qr', label: 'QR', icon: 'qr-code' },
  { value: 'mercado_pago', label: 'Mercado Pago', icon: 'account-balance' },
];

/** Plan Inicio / prueba: medios básicos para operar el local */
export const FREE_PAYMENT_METHODS: PaymentMethodOption[] = [
  { value: 'efectivo', label: 'Efectivo', icon: 'payments' },
  { value: 'debito', label: 'Débito', icon: 'credit-card' },
  { value: 'credito', label: 'Crédito', icon: 'credit-card' },
  { value: 'transferencia', label: 'Transferencia', icon: 'account-balance' },
];

/** @deprecated Preferí getPaymentMethodsForBrand. Se mantiene como Advance para compat. */
export const PAYMENT_METHODS = ADVANCE_PAYMENT_METHODS;

const ALL_PAYMENT_METHODS: PaymentMethodOption[] = [
  ...ADVANCE_PAYMENT_METHODS,
  ...STANDARD_PAYMENT_METHODS,
];

const LEGACY_LABELS: Record<string, string> = {
  transferencia: 'Transferencia',
  mercado_pago: 'Mercado Pago',
};

export function slugifyPaymentMethodId(label: string, existingIds: string[] = []): string {
  const base =
    label
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'pago';
  const taken = new Set(existingIds.map((id) => id.toLowerCase()));
  if (!taken.has(base)) return base;
  let idx = 2;
  while (taken.has(`${base}_${idx}`)) idx += 1;
  return `${base}_${idx}`;
}

export function normalizeBrandPaymentMethods(
  list: BrandPaymentMethod[] | null | undefined
): PaymentMethodOption[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  const seen = new Set<string>();
  const out: PaymentMethodOption[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const value = String(item.value ?? '').trim();
    const label = String(item.label ?? '').trim();
    if (!value || !label || seen.has(value)) continue;
    seen.add(value);
    const known = ALL_PAYMENT_METHODS.find((pm) => pm.value === value);
    const icon =
      typeof item.icon === 'string' && item.icon.trim()
        ? item.icon.trim()
        : (known?.icon ?? 'account-balance');
    const alias =
      typeof item.alias === 'string' && item.alias.trim() ? item.alias.trim() : undefined;
    out.push(alias ? { value, label, icon, alias } : { value, label, icon });
  }
  return out;
}

export function getPaymentMethodLabel(
  method: string,
  storedLabel?: string,
  customMethods?: BrandPaymentMethod[] | null
): string {
  if (storedLabel) return storedLabel;
  if (customMethods?.length) {
    const custom = customMethods.find((pm) => pm.value === method);
    if (custom?.label) return custom.label;
  }
  const found = ALL_PAYMENT_METHODS.find((pm) => pm.value === method);
  if (found) return found.label;
  return LEGACY_LABELS[method] ?? method;
}

export function getPaymentMethodAlias(
  method: PaymentMethod | null | undefined,
  customMethods?: BrandPaymentMethod[] | null
): string | null {
  if (!method) return null;
  if (customMethods?.length) {
    const custom = customMethods.find((pm) => pm.value === method);
    if (custom) return custom.alias?.trim() || null;
  }
  return ALL_PAYMENT_METHODS.find((pm) => pm.value === method)?.alias ?? null;
}

/**
 * Métodos de pago visibles para la marca.
 * - Si la marca guardó `paymentMethods` personalizados (Advance o Pro+), se usa esa lista.
 * - Advance sin lista personalizada: catálogo nominado histórico.
 * - Inicio: efectivo, débito, crédito y transferencia.
 * - Pro+: estándar completo (o subset guardado en brand.paymentMethodIds).
 */
export function getPaymentMethodsForBrand(input: {
  brandId?: string | null;
  planId?: string | null;
  enabledMethodIds?: PaymentMethod[] | null;
  customMethods?: BrandPaymentMethod[] | null;
}): PaymentMethodOption[] {
  const advance = isAdvanceBrand(input.brandId);
  const limits = getPlanLimits(input.planId ?? undefined);
  const custom = normalizeBrandPaymentMethods(input.customMethods);

  if (custom.length > 0 && (advance || limits.multiPayment)) {
    return custom;
  }

  if (advance) {
    return ADVANCE_PAYMENT_METHODS;
  }

  if (!limits.multiPayment) {
    return FREE_PAYMENT_METHODS;
  }

  const enabled = input.enabledMethodIds?.filter(Boolean) ?? [];
  if (enabled.length > 0) {
    const selected = STANDARD_PAYMENT_METHODS.filter((pm) => enabled.includes(pm.value));
    return selected.length > 0 ? selected : FREE_PAYMENT_METHODS;
  }

  return STANDARD_PAYMENT_METHODS;
}

export const INVOICE_ELIGIBLE_METHODS: PaymentMethod[] = ['debito', 'credito', 'qr'];

export function formatPaymentSplitsLabel(splits: SalePaymentSplit[]): string {
  return splits
    .map(
      (s) =>
        `${s.paymentMethodLabel ?? getPaymentMethodLabel(s.method)} (${formatCurrency(s.amount)})`
    )
    .join(' + ');
}

export function getSalePaymentLabel(
  sale: Pick<Sale, 'paymentMethod' | 'paymentMethodLabel' | 'paymentSplits'>
): string {
  if (sale.paymentSplits && sale.paymentSplits.length > 1) {
    return sale.paymentMethodLabel ?? formatPaymentSplitsLabel(sale.paymentSplits);
  }
  return getPaymentMethodLabel(sale.paymentMethod, sale.paymentMethodLabel);
}

export function getSaleCashAmount(
  sale: Pick<Sale, 'paymentMethod' | 'total' | 'paymentSplits'>
): number {
  if (sale.paymentSplits?.length) {
    return sale.paymentSplits
      .filter((s) => s.method === 'efectivo')
      .reduce((sum, s) => sum + s.amount, 0);
  }
  return sale.paymentMethod === 'efectivo' ? sale.total : 0;
}

export function saleUsesPaymentMethod(
  sale: Pick<Sale, 'paymentMethod' | 'paymentSplits'>,
  method: PaymentMethod
): boolean {
  if (sale.paymentSplits?.length) {
    return sale.paymentSplits.some((s) => s.method === method);
  }
  return sale.paymentMethod === method;
}

export function saleHasInvoiceEligiblePayment(
  sale: Pick<Sale, 'paymentMethod' | 'paymentSplits'>
): boolean {
  if (sale.paymentSplits?.length) {
    return sale.paymentSplits.some((s) => INVOICE_ELIGIBLE_METHODS.includes(s.method));
  }
  return INVOICE_ELIGIBLE_METHODS.includes(sale.paymentMethod);
}

export function isInvoiceEligibleMethod(method: PaymentMethod | null | undefined): boolean {
  return !!method && INVOICE_ELIGIBLE_METHODS.includes(method);
}

export function buildSalePaymentData(
  methods: PaymentMethod[],
  amounts: number[] | undefined,
  _total: number,
  customMethods?: BrandPaymentMethod[] | null
): {
  paymentMethod: PaymentMethod;
  paymentMethodLabel: string;
  paymentSplits?: SalePaymentSplit[];
} {
  if (methods.length <= 1) {
    const method = methods[0];
    return {
      paymentMethod: method,
      paymentMethodLabel: getPaymentMethodLabel(method, undefined, customMethods),
    };
  }

  const splits: SalePaymentSplit[] = methods.map((method, i) => ({
    method,
    amount: amounts![i],
    paymentMethodLabel: getPaymentMethodLabel(method, undefined, customMethods),
  }));

  return {
    paymentMethod: methods[0],
    paymentMethodLabel: formatPaymentSplitsLabel(splits),
    paymentSplits: splits,
  };
}
