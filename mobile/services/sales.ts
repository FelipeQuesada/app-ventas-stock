import {
  collection,
  getDocs,
  getDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  Timestamp,
  writeBatch,
  runTransaction,
  doc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { listByBrand, withBrandFields } from '@/lib/brandQuery';
import { requireBrandId } from '@/lib/brandScope';
import { Sale, SaleItem, PaymentMethod, SaleCustomer, DiscountType, SalePaymentSplit } from '@/types';
import { saveCustomer } from '@/services/customers';
import { aggregateProductQuantities, isExtraItem } from '@/utils/sale';
import { buildBranchStockWrite, resolveBranchStock } from '@advance-coat/shared';
import { getDefaultBranchId, getStockBranchId } from '@/lib/brandScope';
import { normalizePhoneKey } from '@/utils/phone';
const COLLECTION = 'sales';

/** Firestore rechaza `undefined`, `NaN` e `Infinity` dentro del documento. */
function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => {
      if (entry === undefined) return false;
      if (typeof entry === 'number' && !Number.isFinite(entry)) return false;
      return true;
    })
  ) as T;
}

function mapSale(id: string, data: Record<string, unknown>): Sale {
  const legacyCustomer = data.customer as SaleCustomer | undefined;
  return {
    id,
    date: (data.date as Timestamp)?.toDate?.() ?? new Date(),
    items: data.items as SaleItem[],
    paymentMethod: data.paymentMethod as PaymentMethod,
    paymentMethodLabel: data.paymentMethodLabel as string | undefined,
    paymentSplits: data.paymentSplits as SalePaymentSplit[] | undefined,
    customer: legacyCustomer ?? {
      name: '',
      email: '',
      phone: '',
    },
    subtotal: (data.subtotal as number) ?? (data.total as number),
    discountType: data.discountType as DiscountType | undefined,
    discountValue: data.discountValue as number | undefined,
    discountAmount: data.discountAmount as number | undefined,
    total: data.total as number,
    amountPaid: data.amountPaid as number | undefined,
    change: data.change as number | undefined,
    customerCount: (data.customerCount as number) ?? 1,
    wantsInvoice: data.wantsInvoice === true,
    invoiceIssued: data.invoiceIssued === true,
    createdBy: data.createdBy as string,
    createdByName: data.createdByName as string | undefined,
    createdAt: (data.createdAt as Timestamp)?.toDate?.() ?? new Date(),
    branchId: typeof data.branchId === 'string' ? data.branchId : undefined,
  };
}

export async function getSales(): Promise<Sale[]> {
  const docs = await listByBrand(COLLECTION, [orderBy('date', 'desc')]);
  const sales: Sale[] = [];
  for (const d of docs) {
    if (d.data().recordType === 'presupuesto') continue;
    try {
      sales.push(mapSale(d.id, d.data()));
    } catch (error) {
      console.warn('Venta ilegible omitida', d.id, error);
    }
  }
  return sales;
}

export async function getSalesByDateRange(start: Date, end: Date): Promise<Sale[]> {
  const docs = await listByBrand(COLLECTION, [
    where('date', '>=', Timestamp.fromDate(start)),
    where('date', '<=', Timestamp.fromDate(end)),
    orderBy('date', 'desc'),
  ]);
  const sales: Sale[] = [];
  for (const d of docs) {
    if (d.data().recordType === 'presupuesto') continue;
    try {
      sales.push(mapSale(d.id, d.data()));
    } catch (error) {
      console.warn('Venta ilegible omitida', d.id, error);
    }
  }
  return sales;
}

export interface CreateSaleInput {
  date: Date;
  items: SaleItem[];
  paymentMethod: PaymentMethod;
  paymentMethodLabel: string;
  paymentSplits?: SalePaymentSplit[];
  customer: SaleCustomer;
  subtotal: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountAmount?: number;
  total: number;
  amountPaid?: number;
  change?: number;
  createdBy: string;
  createdByName?: string;
  wantsInvoice?: boolean;
}

export type CreateSaleOptions = {
  skipOfflineQueue?: boolean;
};

export async function createSale(
  input: CreateSaleInput,
  options: CreateSaleOptions = {}
): Promise<string> {
  const { enqueueSale, isLikelyNetworkError } = await import('@/services/offlineQueue');
  const { logAudit } = await import('@/services/audit');

  try {
    const saleId = await commitSaleCreate(input);
    try {
      await logAudit({
        action: 'sale_create',
        entityType: 'sale',
        entityId: saleId,
        summary: `Venta por $${input.total}`,
        userId: input.createdBy,
        userName: input.createdByName,
        meta: { total: input.total, paymentMethod: input.paymentMethod },
      });
    } catch (auditError) {
      console.warn('Venta registrada, pero el audit log falló:', auditError);
    }
    return saleId;
  } catch (error) {
    if (!options.skipOfflineQueue && isLikelyNetworkError(error)) {
      await enqueueSale(input);
      const offlineError = new Error(
        'Sin conexión. La venta quedó en cola y se sincronizará automáticamente.'
      );
      (offlineError as Error & { queued?: boolean }).queued = true;
      throw offlineError;
    }
    throw error;
  }
}

async function commitSaleCreate(input: CreateSaleInput): Promise<string> {
  const normalizedCustomer = {
    name: input.customer.name.trim(),
    email: input.customer.email.trim().toLowerCase(),
    phone: input.customer.phone.trim(),
    cuit: input.customer.cuit?.trim() || '',
  };

  if (normalizedCustomer.name || normalizedCustomer.email || normalizedCustomer.phone) {
    try {
      await saveCustomer(normalizedCustomer);
    } catch (error) {
      console.warn('No se pudo guardar el cliente; se registra la venta igual', error);
    }
  }

  const quantities = aggregateProductQuantities(input.items);
  const saleRef = doc(collection(db, COLLECTION));

  await runTransaction(db, async (tx) => {
    const branchId = getStockBranchId();
    const defaultBranchId = getDefaultBranchId();
    const stockUpdates: { ref: ReturnType<typeof doc>; fields: Record<string, unknown> }[] = [];

    for (const [productId, totalQty] of quantities) {
      const productRef = doc(db, 'products', productId);
      const snap = await tx.get(productRef);
      if (!snap.exists()) {
        throw new Error('Uno de los productos ya no está disponible');
      }
      const data = snap.data() as Record<string, unknown>;
      const currentStock = branchId
        ? resolveBranchStock(data, branchId, defaultBranchId)
        : Number(data.stock) || 0;
      if (currentStock < totalQty) {
        const name = String(data.name ?? 'un producto');
        throw new Error(`Stock insuficiente para ${name}. Quedan ${currentStock}.`);
      }
      const next = currentStock - totalQty;
      stockUpdates.push({
        ref: productRef,
        fields: branchId
          ? buildBranchStockWrite(data, branchId, next, defaultBranchId)
          : { stock: next },
      });
    }

    for (const update of stockUpdates) {
      tx.update(update.ref, update.fields);
    }

    tx.set(
      saleRef,
      withBrandFields({
        date: Timestamp.fromDate(input.date),
        items: input.items.map((item) => withoutUndefined(item)),
        paymentMethod: input.paymentMethod,
        paymentMethodLabel: input.paymentMethodLabel,
        paymentSplits: input.paymentSplits ?? null,
        customer: normalizedCustomer,
        subtotal: input.subtotal,
        discountType: input.discountType ?? null,
        discountValue: input.discountValue ?? 0,
        discountAmount: input.discountAmount ?? 0,
        total: input.total,
        amountPaid: input.amountPaid ?? null,
        change: input.change ?? null,
        customerCount: 1,
        wantsInvoice: input.wantsInvoice === true,
        invoiceIssued: false,
        createdBy: input.createdBy,
        createdByName: input.createdByName ?? '',
        createdAt: serverTimestamp(),
      })
    );
  });

  return saleRef.id;
}

export async function getSalesNeedingInvoice(): Promise<Sale[]> {
  const sales = await getSales();
  return sales.filter((sale) => sale.wantsInvoice && !sale.invoiceIssued);
}

export async function markSaleInvoiceIssued(
  saleId: string,
  issuedBy?: { userId: string; userName?: string }
): Promise<void> {
  await updateDoc(doc(db, COLLECTION, saleId), {
    invoiceIssued: true,
    invoiceIssuedAt: serverTimestamp(),
    invoiceIssuedBy: issuedBy?.userId ?? '',
    invoiceIssuedByName: issuedBy?.userName ?? '',
  });
  const { logAudit } = await import('@/services/audit');
  await logAudit({
    action: 'sale_update',
    entityType: 'sale',
    entityId: saleId,
    summary: 'Factura marcada como emitida',
    userId: issuedBy?.userId ?? '',
    userName: issuedBy?.userName,
  });
}

export async function getSale(saleId: string): Promise<Sale | null> {
  const snap = await getDoc(doc(db, COLLECTION, saleId));
  if (!snap.exists()) return null;
  return mapSale(snap.id, snap.data());
}

export async function updateSale(
  saleId: string,
  input: CreateSaleInput,
  previousItems: SaleItem[]
): Promise<void> {
  const normalizedCustomer = {
    name: input.customer.name.trim(),
    email: input.customer.email.trim().toLowerCase(),
    phone: input.customer.phone.trim(),
    cuit: input.customer.cuit?.trim() || '',
  };

  if (normalizedCustomer.name || normalizedCustomer.email || normalizedCustomer.phone) {
    try {
      await saveCustomer(normalizedCustomer);
    } catch (error) {
      console.warn('No se pudo guardar el cliente; se actualiza la venta igual', error);
    }
  }

  const existingSale = await getSale(saleId);
  const saleBranchId = existingSale?.branchId || getStockBranchId();

  const batch = writeBatch(db);
  const stockDeltas = new Map<string, number>();

  for (const item of previousItems) {
    if (isExtraItem(item)) continue;
    stockDeltas.set(item.productId, (stockDeltas.get(item.productId) ?? 0) + item.quantity);
  }

  for (const item of input.items) {
    if (isExtraItem(item)) continue;
    stockDeltas.set(item.productId, (stockDeltas.get(item.productId) ?? 0) - item.quantity);
  }

  for (const [productId, delta] of stockDeltas) {
    if (delta === 0) continue;

    const productRef = doc(db, 'products', productId);
    const productSnap = await getDoc(productRef);
    if (!productSnap.exists()) continue;

    const data = productSnap.data() as Record<string, unknown>;
    const branchId = saleBranchId;
    const currentStock = branchId
      ? resolveBranchStock(data, branchId, getDefaultBranchId())
      : Number(data.stock) || 0;
    const newStock = currentStock + delta;
    if (newStock < 0) {
      throw new Error('Stock insuficiente para uno de los productos');
    }

    batch.update(
      productRef,
      branchId
        ? buildBranchStockWrite(data, branchId, newStock, getDefaultBranchId())
        : { stock: newStock }
    );
  }

  const saleRef = doc(db, COLLECTION, saleId);
  batch.update(saleRef, {
    date: Timestamp.fromDate(input.date),
    items: input.items.map((item) => withoutUndefined(item)),
    paymentMethod: input.paymentMethod,
    paymentMethodLabel: input.paymentMethodLabel,
    paymentSplits: input.paymentSplits ?? null,
    customer: normalizedCustomer,
    subtotal: input.subtotal,
    discountType: input.discountType ?? null,
    discountValue: input.discountValue ?? 0,
    discountAmount: input.discountAmount ?? 0,
    total: input.total,
    amountPaid: input.amountPaid ?? null,
    change: input.change ?? null,
    wantsInvoice: input.wantsInvoice === true,
    updatedBy: input.createdBy,
    updatedByName: input.createdByName ?? '',
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  const { logAudit } = await import('@/services/audit');
  await logAudit({
    action: 'sale_update',
    entityType: 'sale',
    entityId: saleId,
    summary: `Venta editada — total $${input.total}`,
    userId: input.createdBy,
    userName: input.createdByName,
  });
}

export async function deleteSale(
  saleId: string,
  deletedBy?: { userId: string; userName?: string }
): Promise<void> {
  const saleRef = doc(db, COLLECTION, saleId);
  const snap = await getDoc(saleRef);
  if (!snap.exists()) throw new Error('Venta no encontrada');

  const sale = mapSale(snap.id, snap.data());
  const batch = writeBatch(db);
  const quantities = aggregateProductQuantities(sale.items ?? []);

  for (const [productId, totalQty] of quantities) {
    const productRef = doc(db, 'products', productId);
    const productSnap = await getDoc(productRef);
    if (productSnap.exists()) {
      const data = productSnap.data() as Record<string, unknown>;
      const branchId = sale.branchId || getDefaultBranchId();
      const currentStock = branchId
        ? resolveBranchStock(data, branchId, getDefaultBranchId())
        : Number(data.stock) || 0;
      batch.update(
        productRef,
        branchId
          ? buildBranchStockWrite(data, branchId, currentStock + totalQty, getDefaultBranchId())
          : { stock: currentStock + totalQty }
      );
    }
  }

  batch.delete(saleRef);
  await batch.commit();

  if (deletedBy?.userId) {
    const { logAudit } = await import('@/services/audit');
    await logAudit({
      action: 'sale_delete',
      entityType: 'sale',
      entityId: saleId,
      summary: `Venta eliminada — total $${sale.total}`,
      userId: deletedBy.userId,
      userName: deletedBy.userName,
    });
  }
}

export function getTodaySales(sales: Sale[]): Sale[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return sales.filter((s) => s.date >= today && s.date < tomorrow);
}

export function getMonthSales(sales: Sale[], date = new Date()): Sale[] {
  const start = new Date(date.getFullYear(), date.getMonth(), 1);
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59);
  return sales.filter((s) => s.date >= start && s.date <= end);
}

export function getDaySales(sales: Sale[], date = new Date()): Sale[] {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
  return sales.filter((s) => s.date >= start && s.date <= end);
}

export function getSalesByCustomerPhone(sales: Sale[], phone: string): Sale[] {
  const key = normalizePhoneKey(phone);
  if (!key) return [];
  return sales.filter((sale) => normalizePhoneKey(sale.customer?.phone) === key);
}

export interface CustomerPurchaseStats {
  sales: Sale[];
  saleCount: number;
  totalSpent: number;
  topProduct: { name: string; quantity: number } | null;
}

export function getCustomerPurchaseStats(sales: Sale[], phone: string): CustomerPurchaseStats {
  const customerSales = getSalesByCustomerPhone(sales, phone);
  const totalSpent = customerSales.reduce((sum, sale) => sum + sale.total, 0);

  const qtyByProduct = new Map<string, number>();
  for (const sale of customerSales) {
    for (const item of sale.items ?? []) {
      if (item.isExtra) continue;
      const name = item.productName || 'Producto';
      qtyByProduct.set(name, (qtyByProduct.get(name) ?? 0) + item.quantity);
    }
  }

  let topProduct: CustomerPurchaseStats['topProduct'] = null;
  for (const [name, quantity] of qtyByProduct) {
    if (!topProduct || quantity > topProduct.quantity) {
      topProduct = { name, quantity };
    }
  }

  return {
    sales: customerSales,
    saleCount: customerSales.length,
    totalSpent,
    topProduct,
  };
}

export async function fetchCustomerPurchaseStats(phone: string): Promise<CustomerPurchaseStats> {
  const sales = await getSales();
  return getCustomerPurchaseStats(sales, phone);
}

export { calculateDiscount } from '@/utils/discount';
