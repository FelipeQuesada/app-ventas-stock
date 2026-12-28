import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  writeBatch,
  query,
  where,
  orderBy,
  serverTimestamp,
  limit,
} from 'firebase/firestore';
import {
  buildBranchStockWrite,
  readStockByBranch,
  resolveBranchStock,
} from '@advance-coat/shared';
import { listByBrand } from '../lib/brandQuery';
import { invalidateProductsCache } from './products';
import type { Branch } from '@advance-coat/shared';
import {
  canCreateBranch,
  evaluateBrandEntitlement,
  getPlanLimits,
} from '@advance-coat/shared';
import { db } from '../lib/firebase';
import { getBrand } from './brands';
import { requireBrandId } from '../lib/brandScope';

const COLLECTION = 'branches';

function mapBranch(id: string, data: Record<string, unknown>): Branch {
  return {
    id,
    brandId: String(data.brandId || ''),
    name: String(data.name || 'Sucursal'),
    isDefault: data.isDefault === true,
    address: typeof data.address === 'string' ? data.address : undefined,
    phone: typeof data.phone === 'string' ? data.phone : undefined,
    active: data.active !== false,
    createdAt: (data.createdAt as { toDate?: () => Date })?.toDate?.(),
    updatedAt: (data.updatedAt as { toDate?: () => Date })?.toDate?.(),
  };
}

export async function listBranches(brandId?: string): Promise<Branch[]> {
  const bid = brandId || requireBrandId();
  try {
    const q = query(
      collection(db, COLLECTION),
      where('brandId', '==', bid),
      orderBy('name')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapBranch(d.id, d.data()));
  } catch {
    const snap = await getDocs(
      query(collection(db, COLLECTION), where('brandId', '==', bid))
    );
    return snap.docs
      .map((d) => mapBranch(d.id, d.data()))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }
}

export async function getBranch(branchId: string): Promise<Branch | null> {
  const snap = await getDoc(doc(db, COLLECTION, branchId));
  if (!snap.exists()) return null;
  return mapBranch(snap.id, snap.data());
}

/**
 * Garantiza al menos la sucursal "Principal" para la marca.
 * Idempotente: si ya hay sucursales, no crea otra.
 */
export async function ensureDefaultBranch(brandId: string): Promise<Branch> {
  const existing = await listBranches(brandId);
  const def = existing.find((b) => b.isDefault) || existing[0];
  if (def) return def;

  const id = doc(collection(db, COLLECTION)).id;
  const payload = {
    brandId,
    name: 'Principal',
    isDefault: true,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, COLLECTION, id), payload);
  return mapBranch(id, { ...payload, createdAt: new Date(), updatedAt: new Date() });
}

async function initializeBranchStock(input: {
  brandId: string;
  defaultBranchId: string;
  newBranchId: string;
  copyFromBranchId?: string | null;
}): Promise<void> {
  const docs = await listByBrand('products', [], input.brandId);
  for (let i = 0; i < docs.length; i += 400) {
    const batch = writeBatch(db);
    const chunk = docs.slice(i, i + 400);
    for (const productDoc of chunk) {
      const data = productDoc.data() as Record<string, unknown>;
      const map = readStockByBranch(data);
      if (map[input.defaultBranchId] == null) {
        map[input.defaultBranchId] =
          typeof data.stock === 'number' ? data.stock : Number(data.stock) || 0;
      }
      const copied = input.copyFromBranchId
        ? resolveBranchStock(
            { ...data, stockByBranch: map },
            input.copyFromBranchId,
            input.defaultBranchId,
          )
        : 0;
      const write = buildBranchStockWrite(
        { ...data, stockByBranch: map },
        input.newBranchId,
        copied,
        input.defaultBranchId,
      );
      batch.update(productDoc.ref, {
        stock: write.stock,
        stockByBranch: write.stockByBranch,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
  invalidateProductsCache();
}

/** Copia el stock de una sucursal a otra. No descuenta el origen. */
export async function copyBranchStock(
  fromBranchId: string,
  toBranchId: string,
  brandId?: string,
): Promise<void> {
  const bid = brandId || requireBrandId();
  const branches = await listBranches(bid);
  const defaultBranchId = branches.find((b) => b.isDefault)?.id || branches[0]?.id;
  if (!defaultBranchId) throw new Error('No hay sucursal principal.');
  if (fromBranchId === toBranchId) throw new Error('Elegí otra sucursal de origen.');
  await initializeBranchStock({
    brandId: bid,
    defaultBranchId,
    newBranchId: toBranchId,
    copyFromBranchId: fromBranchId,
  });
}

export async function createBranch(input: {
  name: string;
  address?: string;
  phone?: string;
  brandId?: string;
  /** null/undefined = empezar en 0. Un id copia el stock de esa sucursal. */
  copyStockFromBranchId?: string | null;
}): Promise<Branch> {
  const brandId = input.brandId || requireBrandId();
  const brand = await getBrand(brandId);
  if (!brand) throw new Error('Marca no encontrada.');

  const current = await listBranches(brandId);
  const entitlement = evaluateBrandEntitlement(brand);
  const check = canCreateBranch(entitlement, current.length);
  if (!check.ok) throw new Error(check.message || 'No podés crear más sucursales.');

  const name = input.name.trim();
  if (name.length < 2) throw new Error('Ingresá un nombre de sucursal.');

  const id = doc(collection(db, COLLECTION)).id;
  const payload = {
    brandId,
    name,
    address: input.address?.trim() || null,
    phone: input.phone?.trim() || null,
    isDefault: current.length === 0,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, COLLECTION, id), payload);

  if (current.length >= 1) {
    const defaultBranchId = current.find((b) => b.isDefault)?.id || current[0].id;
    await initializeBranchStock({
      brandId,
      defaultBranchId,
      newBranchId: id,
      copyFromBranchId: input.copyStockFromBranchId || null,
    });
  }

  return mapBranch(id, {
    ...payload,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

export async function updateBranch(
  branchId: string,
  data: Partial<{ name: string; address: string | null; phone: string | null; active: boolean }>
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (data.name !== undefined) payload.name = data.name.trim();
  if (data.address !== undefined) payload.address = data.address;
  if (data.phone !== undefined) payload.phone = data.phone;
  if (data.active !== undefined) payload.active = data.active;
  await updateDoc(doc(db, COLLECTION, branchId), payload);
}

export function getMaxBranchesForBrand(planId: string | undefined): number | null {
  return getPlanLimits(planId).maxBranches;
}

/** Busca sucursal por id dentro de una marca (validación rápida). */
export async function branchBelongsToBrand(
  branchId: string,
  brandId: string
): Promise<boolean> {
  const b = await getBranch(branchId);
  return Boolean(b && b.brandId === brandId && b.active !== false);
}

export async function countBranches(brandId: string): Promise<number> {
  const q = query(
    collection(db, COLLECTION),
    where('brandId', '==', brandId),
    limit(50)
  );
  const snap = await getDocs(q);
  return snap.size;
}
