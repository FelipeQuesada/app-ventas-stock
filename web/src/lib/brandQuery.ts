import {
  collection,
  getDocs,
  query,
  where,
  type QueryConstraint,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from './firebase';
import { getActiveBranchId, requireBrandId } from './brandScope';

/**
 * Lista docs filtrados por marca activa.
 * Solo query con brandId (==): las rules de list exigen ese constraint.
 * No hacer scan global: falla para empleados y dejaba dashboards en 0.
 */
export async function listByBrand(
  collectionName: string,
  extra: QueryConstraint[] = [],
  brandId?: string
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const bid = brandId ?? requireBrandId();
  const byId = new Map<string, QueryDocumentSnapshot<DocumentData>>();

  const merge = (docs: QueryDocumentSnapshot<DocumentData>[]) => {
    docs.forEach((d) => byId.set(d.id, d));
  };

  // 1) Query indexada: brandId + extras (orderBy, etc.)
  try {
    const snap = await getDocs(
      query(collection(db, collectionName), where('brandId', '==', bid), ...extra)
    );
    merge(snap.docs);
    return [...byId.values()];
  } catch (err) {
    // 2) Sin índice compuesto: solo brandId y ordenamos en cliente si hace falta
    try {
      const snap = await getDocs(
        query(collection(db, collectionName), where('brandId', '==', bid))
      );
      merge(snap.docs);
      return [...byId.values()];
    } catch (err2) {
      const code =
        (err2 as { code?: string })?.code || (err as { code?: string })?.code || '';
      console.error(`[listByBrand] ${collectionName} brandId=${bid}`, err2 || err);
      if (code === 'permission-denied') {
        throw err2 || err;
      }
      return [];
    }
  }
}

export function withBrandFields<T extends Record<string, unknown>>(
  data: T,
  brandId?: string
): T & { brandId: string; branchId?: string } {
  const bid = brandId ?? requireBrandId();
  const branchId =
    typeof data.branchId === 'string' && data.branchId
      ? data.branchId
      : getActiveBranchId() || undefined;
  if (branchId) {
    return { ...data, brandId: bid, branchId };
  }
  return { ...data, brandId: bid };
}

/** Filtra en cliente por sucursal activa (null = todas). */
export function filterByActiveBranch<T extends { branchId?: string | null }>(
  rows: T[],
  branchId: string | null | undefined = getActiveBranchId()
): T[] {
  if (!branchId) return rows;
  return rows.filter((r) => !r.branchId || r.branchId === branchId);
}
