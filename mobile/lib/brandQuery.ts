import {
  collection,
  getDocs,
  query,
  where,
  type QueryConstraint,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { getStockBranchId, requireBrandId } from '@/lib/brandScope';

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

  try {
    const snap = await getDocs(
      query(collection(db, collectionName), where('brandId', '==', bid), ...extra)
    );
    merge(snap.docs);
    return [...byId.values()];
  } catch (err) {
    try {
      const snap = await getDocs(
        query(collection(db, collectionName), where('brandId', '==', bid))
      );
      merge(snap.docs);
      return [...byId.values()];
    } catch (err2) {
      console.error(`[listByBrand] ${collectionName} brandId=${bid}`, err2 || err);
      throw err2 || err;
    }
  }
}

export function withBrandFields<T extends Record<string, unknown>>(
  data: T,
  brandId?: string
): T & { brandId: string; branchId?: string } {
  const branchId =
    typeof data.branchId === 'string' && data.branchId
      ? data.branchId
      : getStockBranchId() || undefined;
  if (branchId) {
    return { ...data, brandId: brandId ?? requireBrandId(), branchId };
  }
  return { ...data, brandId: brandId ?? requireBrandId() };
}

export function filterByActiveBranch<T extends { branchId?: string | null }>(
  rows: T[],
  branchId: string | null | undefined
): T[] {
  if (!branchId) return rows;
  return rows.filter((r) => !r.branchId || r.branchId === branchId);
}
