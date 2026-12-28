import {
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  addDoc,
  orderBy,
  where,
  serverTimestamp,
  Timestamp,
  runTransaction,
} from "firebase/firestore";
import { format, parseISO, startOfDay, isValid } from "date-fns";
import type { CajaCentral, DailyCaja, Sale } from "@advance-coat/shared";
import {
  DEFAULT_BRAND_ID,
  calculateCajaGanancia,
  calculateCajaTotal,
  calculateCambioCierre,
  getSaleCashAmount,
  carryCajaOpening,
  reconcileOpeningChange,
  isRealCajaCierre,
  type CajaCarryDay,
} from "@advance-coat/shared";
import { db } from "../lib/firebase";
import { listByBrand, withBrandFields } from "../lib/brandQuery";
import { requireBrandId } from "../lib/brandScope";
import { logAudit } from "./audit";

const COLLECTION = "caja";
/** Pozo central vive en la colección `caja` (reglas ya publicadas). */
const CENTRAL_DOC_PREFIX = "_central";

/** advance-coat conserva `_central`; el resto de marcas usa `_central_${brandId}`. */
function centralDocId(): string {
  const brandId = requireBrandId();
  return brandId === DEFAULT_BRAND_ID
    ? CENTRAL_DOC_PREFIX
    : `${CENTRAL_DOC_PREFIX}_${brandId}`;
}

function isCentralDocId(id: string): boolean {
  return id.startsWith(CENTRAL_DOC_PREFIX);
}

const CENTRAL_MOVEMENTS = "cajaCentralMovements";

function dateToId(date: Date): string {
  const day = format(date, "yyyy-MM-dd");
  const brandId = requireBrandId();
  // Advance legacy: ids planos yyyy-MM-dd
  if (brandId === DEFAULT_BRAND_ID) return day;
  return `${brandId}_${day}`;
}

export function parseCajaId(id: string): Date | null {
  const raw = id.includes("_") && !id.startsWith("_central")
    ? id.slice(id.lastIndexOf("_") + 1)
    : id;
  // brandId_yyyy-MM-dd → tomar últimos 10 chars si parecen fecha
  const maybeDate = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? raw
    : id.match(/(\d{4}-\d{2}-\d{2})$/)?.[1];
  if (!maybeDate) return null;
  const parsed = parseISO(maybeDate);
  return isValid(parsed) ? parsed : null;
}

export function getMonthCaja(
  records: DailyCaja[],
  date = new Date(),
): DailyCaja[] {
  const start = new Date(date.getFullYear(), date.getMonth(), 1);
  const end = new Date(
    date.getFullYear(),
    date.getMonth() + 1,
    0,
    23,
    59,
    59,
    999,
  );
  return records.filter((record) => record.date >= start && record.date <= end);
}

export async function getCajaHistory(): Promise<DailyCaja[]> {
  const docs = await listByBrand(COLLECTION, [orderBy("date", "desc")]);
  return docs
    .filter((d) => !isCentralDocId(d.id))
    .map((d) => mapCaja(d.id, d.data()));
}

export async function deleteCaja(date: Date): Promise<void> {
  await deleteDoc(doc(db, COLLECTION, dateToId(date)));
}

export async function deleteCajaRecord(record: DailyCaja): Promise<void> {
  await deleteDoc(doc(db, COLLECTION, record.id));
}

function getTotalGuardado(data: Record<string, unknown>): number {
  if (typeof data.totalGuardado === "number") return data.totalGuardado;
  if (typeof data.guardo === "number") return data.guardo;
  return 0;
}

function mapCaja(id: string, data: Record<string, unknown>): DailyCaja {
  const totalGuardado = getTotalGuardado(data);
  const entryType =
    data.entryType === "retiro" ||
    data.entryType === "fondo" ||
    data.entryType === "cierre"
      ? data.entryType
      : "cierre";
  return {
    id,
    date: (data.date as Timestamp)?.toDate?.() ?? new Date(),
    cajaCambio: (data.cajaCambio as number) || 0,
    cajaTotal: (data.cajaTotal as number) || 0,
    ganancia: (data.ganancia as number) || 0,
    totalGuardado,
    guardo: data.guardo as number | undefined,
    cambioCierre:
      typeof data.cambioCierre === "number"
        ? data.cambioCierre
        : ((data.cajaTotal as number) || 0) - totalGuardado,
    sinMovimiento: data.sinMovimiento === true,
    closedByName: (data.closedByName as string | undefined) || undefined,
    entryType,
    retiroAmount:
      typeof data.retiroAmount === "number" ? data.retiroAmount : undefined,
    balanceAfter:
      typeof data.balanceAfter === "number" ? data.balanceAfter : undefined,
    updatedBy: data.updatedBy as string,
    updatedByName: data.updatedByName as string | undefined,
    updatedAt: (data.updatedAt as Timestamp)?.toDate?.() ?? new Date(),
  };
}

function mapCentral(id: string, data: Record<string, unknown>): CajaCentral {
  return {
    id,
    balance: typeof data.balance === "number" ? data.balance : 0,
    updatedAt: (data.updatedAt as Timestamp)?.toDate?.() ?? new Date(),
    updatedBy: data.updatedBy as string | undefined,
    updatedByName: data.updatedByName as string | undefined,
  };
}

export function getTodayCashTotal(sales: Sale[]): number {
  return getCashTotalForDate(sales, new Date());
}

export function getCashTotalForDate(sales: Sale[], date: Date): number {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    23,
    59,
    59,
    999,
  );
  return sales
    .filter((sale) => {
      if (getSaleCashAmount(sale) <= 0) return false;
      const day = new Date(
        sale.date.getFullYear(),
        sale.date.getMonth(),
        sale.date.getDate(),
      );
      return day >= start && day <= end;
    })
    .reduce((sum, sale) => sum + getSaleCashAmount(sale), 0);
}

export async function getCajaByDate(date: Date): Promise<DailyCaja | null> {
  const id = dateToId(date);
  const snap = await getDoc(doc(db, COLLECTION, id));
  if (!snap.exists()) return null;
  return mapCaja(snap.id, snap.data());
}

/** True si existe documento de cierre real (no fondo ni retiro). */
export async function hasCajaCierreOnDate(date: Date): Promise<boolean> {
  const id = dateToId(date);
  const snap = await getDoc(doc(db, COLLECTION, id));
  if (!snap.exists()) return false;
  const data = snap.data();
  if (data.entryType === "retiro" || data.entryType === "fondo") return false;
  // Cierre actual o legacy con telegramEventId (apps que ya notificaron)
  return (
    data.entryType === "cierre" || typeof data.telegramEventId === "string"
  );
}

/** Día calendario anterior a `from` (default: hoy). */
export function getPreviousCalendarDay(from = new Date()): Date {
  return new Date(from.getFullYear(), from.getMonth(), from.getDate() - 1);
}

/** Último día hábil (lun–vie) anterior a `from`. */
export function getPreviousBusinessDay(from = new Date()): Date {
  let day = getPreviousCalendarDay(from);
  // 0 = domingo, 6 = sábado
  while (day.getDay() === 0 || day.getDay() === 6) {
    day = getPreviousCalendarDay(day);
  }
  return day;
}

/**
 * Si el último día hábil anterior no tiene cierre, lo devuelve; si no, null.
 * Sábados y domingos no se exigen (no se trabaja).
 */
export async function getMissingPreviousDayCierre(
  from = new Date(),
): Promise<Date | null> {
  const previous = getPreviousBusinessDay(from);
  const has = await hasCajaCierreOnDate(previous);
  return has ? null : previous;
}

/** Cierre de un día que no se cargó desde la app (+ retiro opcional). */
export async function registerMissingCajaDay(input: {
  date: Date;
  cajaCambio: number;
  cajaTotal: number;
  totalGuardado: number;
  closedByName: string;
  updatedBy: string;
  updatedByName?: string;
  retiroAmount?: number;
  retiroByName?: string;
}): Promise<void> {
  const existing = await getCajaByDate(input.date);
  if (existing && existing.entryType === "cierre") {
    throw new Error(
      "Ya hay un cierre para esa fecha. Usá Editar en el historial.",
    );
  }
  if (input.totalGuardado < 0) {
    throw new Error("El total guardado no puede ser negativo");
  }
  if (input.totalGuardado > input.cajaTotal) {
    throw new Error("El total guardado no puede superar la caja total");
  }
  const retiro = input.retiroAmount ?? 0;
  if (retiro < 0) throw new Error("El retiro no puede ser negativo");
  if (retiro > input.totalGuardado) {
    throw new Error("El retiro no puede ser mayor a lo guardado ese día");
  }

  const saved = await saveCaja({
    date: input.date,
    cajaCambio: input.cajaCambio,
    cajaTotal: input.cajaTotal,
    totalGuardado: input.totalGuardado,
    depositoCentral: input.totalGuardado,
    closedByName: input.closedByName,
    updatedBy: input.updatedBy,
    updatedByName: input.updatedByName,
  });
  if (saved.centralDepositFailed) {
    throw new Error("El cierre quedó registrado, pero no se pudo sumar el dinero a la caja central.");
  }

  if (retiro > 0) {
    await withdrawFromCajaCentral({
      amount: retiro,
      actorName: input.retiroByName?.trim() || input.closedByName,
      userId: input.updatedBy,
      userName: input.updatedByName,
      date: input.date,
    });
  }
}

function dayId(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function addCalendarDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/**
 * Cambio de apertura: remanente del último cierre, más el efectivo de los días
 * que quedaron sin cierre. No reutiliza el cambio de apertura del día anterior.
 */
export async function getCajaCambioFromPreviousDay(
  date: Date,
): Promise<number> {
  const chain = await buildCarryDaysBefore(date);
  return carryCajaOpening(chain);
}

/** Apertura sugerida para un día que todavía no tiene cierre. */
export async function getSuggestedOpeningCambio(
  date: Date,
  existing?: DailyCaja | null,
): Promise<number> {
  const computed = await getCajaCambioFromPreviousDay(date);
  const previous = await getPreviousCaja(date);
  const stalePrevious = previous ? getCambioRemanente(previous) : 0;
  return reconcileOpeningChange({
    computed,
    stalePrevious,
    todayCajaCambio: existing && existing.entryType !== "retiro" ? existing.cajaCambio : null,
    todayIsCierre: existing ? isRealCajaCierre(existing) : false,
  });
}

async function buildCarryDaysBefore(date: Date): Promise<CajaCarryDay[]> {
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const lookbackStart = addCalendarDays(end, -60);
  const docs = await listByBrand(COLLECTION, [
    where("date", ">=", Timestamp.fromDate(lookbackStart)),
    where("date", "<", Timestamp.fromDate(end)),
    orderBy("date", "desc"),
  ]);

  const byDay = new Map<string, DailyCaja>();
  for (const d of docs) {
    if (isCentralDocId(d.id)) continue;
    const record = mapCaja(d.id, d.data());
    if (record.entryType === "retiro") continue;
    if (record.date < lookbackStart || record.date >= end) continue;
    const key = dayId(record.date);
    if (!byDay.has(key)) byDay.set(key, record);
  }

  const { getSalesByDateRange } = await import("./sales");
  const yesterdayEnd = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1, 23, 59, 59, 999);
  const sales = await getSalesByDateRange(lookbackStart, yesterdayEnd, {
    allBranches: true,
  });
  const cashByDay = new Map<string, number>();
  for (const sale of sales) {
    const cash = getSaleCashAmount(sale);
    if (cash <= 0) continue;
    const key = dayId(sale.date);
    cashByDay.set(key, (cashByDay.get(key) ?? 0) + cash);
  }

  const days: CajaCarryDay[] = [];
  for (let cursor = new Date(lookbackStart); cursor < end; cursor = addCalendarDays(cursor, 1)) {
    const key = dayId(cursor);
    const record = byDay.get(key);
    days.push({
      dateId: key,
      cashSales: cashByDay.get(key) ?? 0,
      record: record
        ? {
            entryType: record.entryType,
            cajaCambio: record.cajaCambio,
            cajaTotal: record.cajaTotal,
            totalGuardado: record.totalGuardado,
            cambioCierre: record.cambioCierre,
          }
        : null,
    });
  }
  return days;
}

export async function getPreviousCaja(date: Date): Promise<DailyCaja | null> {
  const docs = await listByBrand(COLLECTION, [
    where("date", "<", Timestamp.fromDate(startOfDay(date))),
    orderBy("date", "desc"),
  ]);
  for (const d of docs) {
    if (isCentralDocId(d.id)) continue;
    const record = mapCaja(d.id, d.data());
    if (record.entryType === "retiro") continue;
    return record;
  }
  return null;
}

function getCambioRemanente(record: DailyCaja): number {
  if (typeof record.cambioCierre === "number") return record.cambioCierre;
  return record.cajaTotal - record.totalGuardado;
}

/** One-shot: arrancar pozo en 0 y no volver a sembrar desde cierres viejos. */
const CENTRAL_RESET_KEY = "v2-zero-2026-08-27";

function centralRef() {
  return doc(db, COLLECTION, centralDocId());
}

/**
 * Lee o crea el pozo central.
 * Solo suma con depósitos al cerrar caja y resta con retiros.
 * No rehidrata desde totalGuardado de días anteriores.
 */
export async function getOrCreateCajaCentral(actor?: {
  userId: string;
  userName?: string;
}): Promise<CajaCentral> {
  const ref = centralRef();
  const snap = await getDoc(ref);
  const actorFields = {
    updatedAt: serverTimestamp(),
    updatedBy: actor?.userId ?? "",
    updatedByName: actor?.userName ?? "system",
  };

  if (snap.exists()) {
    const data = snap.data() as Record<string, unknown>;
    if (data.resetKey !== CENTRAL_RESET_KEY) {
      try {
        // Solo admin puede bajar el saldo a 0 (reglas). Empleados siguen con el doc actual.
        await setDoc(
          ref,
          withBrandFields({
            balance: 0,
            resetKey: CENTRAL_RESET_KEY,
            ...actorFields,
            updatedByName: actor?.userName ?? "reset",
          }),
          { merge: true },
        );
        return {
          id: centralDocId(),
          balance: 0,
          updatedAt: new Date(),
          updatedBy: actor?.userId,
          updatedByName: actor?.userName ?? "reset",
        };
      } catch {
        return mapCentral(snap.id, data);
      }
    }
    return mapCentral(snap.id, data);
  }

  await setDoc(
    ref,
    withBrandFields({
      balance: 0,
      resetKey: CENTRAL_RESET_KEY,
      ...actorFields,
    }),
  );

  return {
    id: centralDocId(),
    balance: 0,
    updatedAt: new Date(),
    updatedBy: actor?.userId,
    updatedByName: actor?.userName ?? "system",
  };
}

export async function depositToCajaCentral(input: {
  amount: number;
  actorName: string;
  userId: string;
  userName?: string;
  cajaDateId?: string;
}): Promise<CajaCentral> {
  if (input.amount <= 0) {
    return getOrCreateCajaCentral({
      userId: input.userId,
      userName: input.userName,
    });
  }

  const ref = centralRef();
  await getOrCreateCajaCentral({
    userId: input.userId,
    userName: input.userName,
  });

  const newBalance = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists() ? (snap.data().balance as number) || 0 : 0;
    const next = current + input.amount;
    tx.set(
      ref,
      withBrandFields({
        balance: next,
        updatedAt: serverTimestamp(),
        updatedBy: input.userId,
        updatedByName: input.userName ?? "",
      }),
      { merge: true },
    );
    return next;
  });

  try {
    await addDoc(
      collection(db, CENTRAL_MOVEMENTS),
      withBrandFields({
        type: "deposito",
        amount: input.amount,
        date: Timestamp.now(),
        actorName: input.actorName,
        userId: input.userId,
        userName: input.userName ?? "",
        cajaDateId: input.cajaDateId ?? "",
        createdAt: serverTimestamp(),
      }),
    );
  } catch {
    // auditoría opcional si las reglas de movements no están publicadas
  }

  await logAudit({
    action: "caja_save",
    entityType: "caja",
    entityId: centralDocId(),
    summary: `Depósito caja central $${input.amount} — ${input.actorName}`,
    userId: input.userId,
    userName: input.userName,
  });

  return {
    id: centralDocId(),
    balance: newBalance,
    updatedAt: new Date(),
    updatedBy: input.userId,
    updatedByName: input.userName,
  };
}

export async function withdrawFromCajaCentral(input: {
  amount: number;
  actorName: string;
  userId: string;
  userName?: string;
  /** Fecha del retiro en historial (default: ahora) */
  date?: Date;
}): Promise<CajaCentral> {
  if (input.amount <= 0)
    throw new Error("Ingresá un monto válido para el retiro");

  const ref = centralRef();
  await getOrCreateCajaCentral({
    userId: input.userId,
    userName: input.userName,
  });

  const newBalance = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists() ? (snap.data().balance as number) || 0 : 0;
    if (input.amount > current) {
      throw new Error("El retiro no puede ser mayor al saldo de caja central");
    }
    const next = current - input.amount;
    tx.set(
      ref,
      withBrandFields({
        balance: next,
        updatedAt: serverTimestamp(),
        updatedBy: input.userId,
        updatedByName: input.userName ?? "",
      }),
      { merge: true },
    );
    return next;
  });

  const eventDate = input.date ?? new Date();
  const historyId = `retiro-${format(eventDate, "yyyy-MM-dd-HHmmss")}`;

  try {
    await addDoc(
      collection(db, CENTRAL_MOVEMENTS),
      withBrandFields({
        type: "retiro",
        amount: input.amount,
        date: Timestamp.fromDate(eventDate),
        actorName: input.actorName,
        userId: input.userId,
        userName: input.userName ?? "",
        createdAt: serverTimestamp(),
      }),
    );
  } catch {
    // auditoría opcional
  }

  await setDoc(
    doc(db, COLLECTION, historyId),
    withBrandFields({
      entryType: "retiro",
      date: Timestamp.fromDate(eventDate),
      cajaCambio: 0,
      cajaTotal: 0,
      ganancia: 0,
      totalGuardado: 0,
      guardo: 0,
      cambioCierre: 0,
      retiroAmount: input.amount,
      balanceAfter: newBalance,
      closedByName: input.actorName,
      telegramEventId: historyId,
      updatedBy: input.userId,
      updatedByName: input.userName ?? "",
      updatedAt: serverTimestamp(),
    }),
  );

  await logAudit({
    action: "caja_save",
    entityType: "caja",
    entityId: historyId,
    summary: `Retiro caja central $${input.amount} — ${input.actorName}`,
    userId: input.userId,
    userName: input.userName,
  });

  return {
    id: centralDocId(),
    balance: newBalance,
    updatedAt: new Date(),
    updatedBy: input.userId,
    updatedByName: input.userName,
  };
}

export interface SaveCajaInput {
  date: Date;
  cajaCambio: number;
  cajaTotal: number;
  totalGuardado: number;
  /** Monto nuevo a depositar en central (= incremento vs totalGuardado previo) */
  depositoCentral?: number;
  sinMovimiento?: boolean;
  closedByName: string;
  updatedBy: string;
  updatedByName?: string;
}

export interface SaveCajaResult {
  centralDepositFailed: boolean;
}

export async function saveCaja(input: SaveCajaInput): Promise<SaveCajaResult> {
  const ganancia = calculateCajaGanancia(input.cajaTotal, input.cajaCambio);
  const cambioCierre = calculateCambioCierre(
    input.cajaTotal,
    input.totalGuardado,
  );
  const id = dateToId(input.date);
  const sinMovimiento = input.sinMovimiento === true;

  const existing = await getCajaByDate(input.date);
  const previousGuardado = existing?.totalGuardado ?? 0;
  const deposito =
    typeof input.depositoCentral === "number"
      ? input.depositoCentral
      : Math.max(0, input.totalGuardado - previousGuardado);

  await setDoc(
    doc(db, COLLECTION, id),
    withBrandFields({
      entryType: "cierre",
      date: Timestamp.fromDate(input.date),
      cajaCambio: input.cajaCambio,
      cajaTotal: input.cajaTotal,
      ganancia,
      totalGuardado: input.totalGuardado,
      guardo: input.totalGuardado,
      cambioCierre,
      sinMovimiento,
      closedByName: input.closedByName,
      telegramEventId: `cierre-${id}-${Date.now()}`,
      updatedBy: input.updatedBy,
      updatedByName: input.updatedByName ?? "",
      updatedAt: serverTimestamp(),
    }),
  );

  // El aviso de Telegram ya se dispara con el setDoc de arriba.
  // El cierre queda guardado aunque falle el depósito; el caller avisa.
  let centralDepositFailed = false;
  if (!sinMovimiento && deposito > 0) {
    try {
      await depositToCajaCentral({
        amount: deposito,
        actorName: input.closedByName,
        userId: input.updatedBy,
        userName: input.updatedByName,
        cajaDateId: id,
      });
    } catch (err) {
      console.error("Depósito a caja central falló tras guardar cierre", err);
      centralDepositFailed = true;
    }
  }

  await logAudit({
    action: "caja_save",
    entityType: "caja",
    entityId: id,
    summary: sinMovimiento
      ? `Caja sin movimiento — cambio $${input.cajaCambio} — ${input.closedByName}`
      : `Caja guardada — total $${input.cajaTotal}, ganancia $${ganancia} — ${input.closedByName}`,
    userId: input.updatedBy,
    userName: input.updatedByName,
  });

  return { centralDepositFailed };
}

/** Guarda el fondo de cambio del día sin cerrar caja ni depositar a central. */
export async function persistCajaCambio(input: {
  date: Date;
  cajaCambio: number;
  cashSales: number;
  updatedBy: string;
  updatedByName?: string;
}): Promise<void> {
  const existing = await getCajaByDate(input.date);
  const cajaTotal = calculateCajaTotal(input.cashSales, input.cajaCambio);
  const totalGuardado = existing?.totalGuardado ?? 0;
  const id = dateToId(input.date);

  await setDoc(
    doc(db, COLLECTION, id),
    withBrandFields({
      date: Timestamp.fromDate(input.date),
      cajaCambio: input.cajaCambio,
      cajaTotal,
      ganancia: calculateCajaGanancia(cajaTotal, input.cajaCambio),
      totalGuardado,
      guardo: totalGuardado,
      cambioCierre: calculateCambioCierre(cajaTotal, totalGuardado),
      sinMovimiento: false,
      // No pisar un cierre real: solo marcar fondo si aún no hubo cierre.
      ...(existing?.entryType === "cierre"
        ? {}
        : { entryType: "fondo" as const }),
      closedByName: existing?.closedByName ?? input.updatedByName ?? "",
      updatedBy: input.updatedBy,
      updatedByName: input.updatedByName ?? "",
      updatedAt: serverTimestamp(),
    }),
    { merge: true },
  );

  await logAudit({
    action: "caja_save",
    entityType: "caja",
    entityId: id,
    summary: `Caja cambio actualizada $${input.cajaCambio} — ${input.updatedByName ?? ""}`,
    userId: input.updatedBy,
    userName: input.updatedByName,
  });
}

export async function updateTotalGuardado(
  date: Date,
  totalGuardado: number,
  cajaCambio: number,
  cajaTotal: number,
  updatedBy: string,
  updatedByName?: string,
): Promise<void> {
  const ganancia = calculateCajaGanancia(cajaTotal, cajaCambio);
  const cambioCierre = calculateCambioCierre(cajaTotal, totalGuardado);
  const id = dateToId(date);

  await setDoc(
    doc(db, COLLECTION, id),
    withBrandFields({
      date: Timestamp.fromDate(date),
      cajaCambio,
      cajaTotal,
      ganancia,
      totalGuardado,
      guardo: totalGuardado,
      cambioCierre,
      updatedBy,
      updatedByName: updatedByName ?? "",
      updatedAt: serverTimestamp(),
    }),
    { merge: true },
  );

  await logAudit({
    action: "caja_save",
    entityType: "caja",
    entityId: id,
    summary: `Caja actualizada — guardado $${totalGuardado}`,
    userId: updatedBy,
    userName: updatedByName,
  });
}
