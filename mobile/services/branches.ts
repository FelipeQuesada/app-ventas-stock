import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { Branch } from '@advance-coat/shared';
import {
  buildBranchStockWrite,
  canCreateBranch,
  evaluateBrandEntitlement,
  readStockByBranch,
  resolveBranchStock,
} from '@advance-coat/shared';
import { db } from '@/lib/firebase';
import { requireBrandId } from '@/lib/brandScope';
import { listByBrand } from '@/lib/brandQuery';
import { getBrand } from '@/services/brands';
import { invalidateProductsCache } from '@/services/products';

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
  const snap = await getDocs(query(collection(db, COLLECTION), where('brandId', '==', bid)));
  return snap.docs
    .map((d) => mapBranch(d.id, d.data()))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export async function ensureDefaultBranch(brandId: string): Promise<Branch> {
  const existing = await listBranches(brandId);
  const found = existing.find((b) => b.isDefault) || existing[0];
  if (found) return found;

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
    for (const productDoc of docs.slice(i, i + 400)) {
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
            input.defaultBranchId
          )
        : 0;
      const write = buildBranchStockWrite(
        { ...data, stockByBranch: map },
        input.newBranchId,
        copied,
        input.defaultBranchId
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

export async function copyBranchStock(
  fromBranchId: string,
  toBranchId: string,
  brandId?: string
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
  copyStockFromBranchId?: string | null;
}): Promise<Branch> {
  const brandId = requireBrandId();
  const brand = await getBrand(brandId);
  if (!brand) throw new Error('Marca no encontrada.');

  const current = await listBranches(brandId);
  const check = canCreateBranch(evaluateBrandEntitlement(brand), current.length);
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
  return mapBranch(id, { ...payload, createdAt: new Date(), updatedAt: new Date() });
}

export async function updateBranch(
  branchId: string,
  data: { name?: string; address?: string | null; phone?: string | null; active?: boolean }
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (data.name !== undefined) payload.name = data.name.trim();
  if (data.address !== undefined) payload.address = data.address;
  if (data.phone !== undefined) payload.phone = data.phone;
  if (data.active !== undefined) payload.active = data.active;
  await updateDoc(doc(db, COLLECTION, branchId), payload);
}
