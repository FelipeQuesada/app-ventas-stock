/** Arrastre del cambio de caja cuando un día no se cerró. */

export interface CajaCarryRecord {
  entryType?: string;
  cajaCambio?: number;
  cajaTotal?: number;
  totalGuardado?: number;
  cambioCierre?: number;
  telegramEventId?: string;
}

export interface CajaCarryDay {
  /** yyyy-MM-dd */
  dateId: string;
  record?: CajaCarryRecord | null;
  cashSales: number;
}

export function isRealCajaCierre(record: CajaCarryRecord | null | undefined): boolean {
  if (!record) return false;
  if (record.entryType === 'retiro' || record.entryType === 'fondo') return false;
  return record.entryType === 'cierre' || typeof record.telegramEventId === 'string';
}

export function cajaRemanente(record: CajaCarryRecord): number {
  if (typeof record.cambioCierre === 'number' && Number.isFinite(record.cambioCierre)) {
    return record.cambioCierre;
  }
  const total = typeof record.cajaTotal === 'number' ? record.cajaTotal : 0;
  const saved = typeof record.totalGuardado === 'number' ? record.totalGuardado : 0;
  return total - saved;
}

/**
 * Cambio con el que abre el día siguiente.
 * Un cierre real deja su remanente. Un día sin cierre suma el cambio de apertura
 * más todas las ventas en efectivo, y resta lo que ya se guardó.
 */
export function carryCajaOpening(previousDays: CajaCarryDay[]): number {
  let leftover = 0;
  let seen = false;

  for (const day of previousDays) {
    const record = day.record && day.record.entryType !== 'retiro' ? day.record : null;
    const cash = Number.isFinite(day.cashSales) ? day.cashSales : 0;

    if (record && isRealCajaCierre(record)) {
      leftover = cajaRemanente(record);
      seen = true;
      continue;
    }

    if (record) {
      const opening =
        typeof record.cajaCambio === 'number' && Number.isFinite(record.cajaCambio)
          ? record.cajaCambio
          : leftover;
      const saved = typeof record.totalGuardado === 'number' ? record.totalGuardado : 0;
      leftover = opening + cash - saved;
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

/** Si hoy ya tiene un fondo, conserva el ajuste manual sobre el cambio sugerido. */
export function reconcileOpeningChange(input: {
  computed: number;
  stalePrevious: number;
  todayCajaCambio?: number | null;
  todayIsCierre?: boolean;
}): number {
  if (input.todayIsCierre && typeof input.todayCajaCambio === 'number') {
    return input.todayCajaCambio;
  }
  if (typeof input.todayCajaCambio !== 'number') return input.computed;
  const delta = input.todayCajaCambio - input.stalePrevious;
  return input.computed + delta;
}
