import { getFirestore, Timestamp, FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';

const ADVANCE_BRAND_ID = 'advance-coat';
const LOOKBACK_DAYS = 60;

interface CarryRecord {
  entryType?: string;
  cajaCambio?: number;
  cajaTotal?: number;
  totalGuardado?: number;
  cambioCierre?: number;
  telegramEventId?: string;
}

function argentinaDateId(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function addDays(dayId: string, days: number): string {
  const [y, m, d] = dayId.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function dayStart(dayId: string): Date {
  return new Date(`${dayId}T00:00:00-03:00`);
}

function cajaDocId(brandId: string, dayId: string): string {
  return brandId === ADVANCE_BRAND_ID ? dayId : `${brandId}_${dayId}`;
}

function isRealCierre(record: CarryRecord | null): boolean {
  if (!record) return false;
  if (record.entryType === 'retiro' || record.entryType === 'fondo') return false;
  return (
    record.entryType === 'cierre' ||
    typeof record.telegramEventId === 'string' ||
    record.entryType == null
  );
}

function remanente(record: CarryRecord): number {
  if (typeof record.cambioCierre === 'number' && Number.isFinite(record.cambioCierre)) {
    return record.cambioCierre;
  }
  return (record.cajaTotal ?? 0) - (record.totalGuardado ?? 0);
}

function cashAmount(data: FirebaseFirestore.DocumentData): number {
  if (data.recordType === 'presupuesto') return 0;
  const splits = Array.isArray(data.paymentSplits) ? data.paymentSplits : null;
  if (splits?.length) {
    return splits
      .filter((s: { method?: string; amount?: number }) => s.method === 'efectivo')
      .reduce((sum: number, s: { amount?: number }) => sum + (Number(s.amount) || 0), 0);
  }
  return data.paymentMethod === 'efectivo' ? Number(data.total) || 0 : 0;
}

function carryOpening(days: { record: CarryRecord | null; cashSales: number }[]): number {
  let leftover = 0;
  let seen = false;
  for (const day of days) {
    const record = day.record && day.record.entryType !== 'retiro' ? day.record : null;
    const cash = day.cashSales;
    if (record && isRealCierre(record)) {
      leftover = remanente(record);
      seen = true;
      continue;
    }
    if (record) {
      const opening = typeof record.cajaCambio === 'number' ? record.cajaCambio : leftover;
      leftover = opening + cash - (record.totalGuardado ?? 0);
      seen = true;
      continue;
    }
    if (cash !== 0 || seen) {
      leftover += cash;
      if (cash !== 0) seen = true;
    }
  }
  return leftover;
}

function saleDayId(value: unknown): string | null {
  const date =
    value instanceof Timestamp
      ? value.toDate()
      : value instanceof Date
        ? value
        : null;
  if (!date) return null;
  return argentinaDateId(date);
}

async function loadBrandCashByDay(
  brandId: string,
  fromDay: string,
  toDay: string
): Promise<Map<string, number>> {
  const start = dayStart(fromDay);
  const end = dayStart(addDays(toDay, 1));
  const snap = await getFirestore()
    .collection('sales')
    .where('brandId', '==', brandId)
    .where('date', '>=', Timestamp.fromDate(start))
    .where('date', '<', Timestamp.fromDate(end))
    .get();
  const cashByDay = new Map<string, number>();
  for (const doc of snap.docs) {
    const data = doc.data();
    const cash = cashAmount(data);
    if (cash <= 0) continue;
    const key = saleDayId(data.date);
    if (!key) continue;
    cashByDay.set(key, (cashByDay.get(key) ?? 0) + cash);
  }
  return cashByDay;
}

async function closeBrand(brandId: string, todayId: string): Promise<number> {
  const db = getFirestore();
  const fromDay = addDays(todayId, -LOOKBACK_DAYS);
  const cashByDay = await loadBrandCashByDay(brandId, fromDay, todayId);

  const records = new Map<string, CarryRecord | null>();
  for (let i = LOOKBACK_DAYS; i >= 0; i -= 1) {
    const dayId = addDays(todayId, -i);
    const snap = await db.collection('caja').doc(cajaDocId(brandId, dayId)).get();
    records.set(dayId, snap.exists ? ((snap.data() || {}) as CarryRecord) : null);
  }

  const sawHistory =
    [...cashByDay.values()].some((n) => n > 0) ||
    [...records.values()].some((record) => record != null);

  if (!sawHistory) return 0;

  let closed = 0;
  let started = false;
  for (let i = LOOKBACK_DAYS; i >= 0; i -= 1) {
    const dayId = addDays(todayId, -i);
    const existing = records.get(dayId) ?? null;
    const cashSalesDay = cashByDay.get(dayId) ?? 0;
    if (existing || cashSalesDay > 0 || i === 0) started = true;
    if (!started) continue;
    if (existing && isRealCierre(existing)) continue;

    const previousDays: { record: CarryRecord | null; cashSales: number }[] = [];
    for (let p = LOOKBACK_DAYS; p >= i + 1; p -= 1) {
      const prevId = addDays(todayId, -p);
      previousDays.push({
        record: records.get(prevId) ?? null,
        cashSales: cashByDay.get(prevId) ?? 0,
      });
    }
    // Días anteriores al lookback no entran; el arrastre arranca en la ventana.

    const computed = carryOpening(previousDays);
    const opening =
      existing && typeof existing.cajaCambio === 'number'
        ? Math.max(computed, existing.cajaCambio)
        : computed;

    const cashSales = cashByDay.get(dayId) ?? 0;
    const totalGuardado = existing?.totalGuardado ?? 0;
    const cajaTotal = cashSales + opening;
    const cambioCierre = cajaTotal - totalGuardado;
    const id = cajaDocId(brandId, dayId);
    const written: CarryRecord = {
      entryType: 'cierre',
      cajaCambio: opening,
      cajaTotal,
      totalGuardado,
      cambioCierre,
      telegramEventId: `cierre-${id}-${Date.now()}`,
    };

    await db.collection('caja').doc(id).set(
      {
        brandId,
        entryType: 'cierre',
        date: Timestamp.fromDate(dayStart(dayId)),
        cajaCambio: opening,
        cajaTotal,
        ganancia: cajaTotal - opening,
        totalGuardado,
        guardo: totalGuardado,
        cambioCierre,
        sinMovimiento: cashSales === 0 && totalGuardado === 0,
        closedByName: 'Cierre automático',
        telegramEventId: written.telegramEventId,
        updatedBy: 'system',
        updatedByName: 'Cierre automático',
        autoClosed: true,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    records.set(dayId, written);
    closed += 1;
    logger.info('Caja cerrada automáticamente', { brandId, dayId, opening, cashSales, cambioCierre });
  }
  return closed;
}

/** Cierra cada día sin cierre, sumando el efectivo para que el cambio no se pierda. */
export async function autoCloseMissingCajas(dayId = argentinaDateId()): Promise<void> {
  const brands = await getFirestore().collection('brands').get();
  let closed = 0;
  for (const brand of brands.docs) {
    try {
      closed += await closeBrand(brand.id, dayId);
    } catch (err) {
      logger.error('No se pudo cerrar caja automáticamente', { brandId: brand.id, dayId, err });
    }
  }
  logger.info('autoCloseMissingCajas', { dayId, brands: brands.size, closed });
}
