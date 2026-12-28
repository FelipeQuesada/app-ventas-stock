import {
  collection,
  doc,
  getDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import type { Product } from '@advance-coat/shared';
import { buildBranchStockWrite, resolveVisibleStock } from '@advance-coat/shared';
import { db, storage } from '../lib/firebase';
import { logAudit } from './audit';
import { listByBrand, withBrandFields } from '../lib/brandQuery';
import {
  getActiveBranchId,
  getDefaultBranchId,
  getKnownBranchIds,
  getStockBranchId,
  requireBrandId,
} from '../lib/brandScope';

const COLLECTION = 'products';
const PRODUCTS_TTL_MS = 60_000;

let productsCache: { at: number; brandId: string; branchKey: string; data: Product[] } | null = null;
let productsInflight: Promise<Product[]> | null = null;

export function invalidateProductsCache() {
  productsCache = null;
}

function branchCacheKey(): string {
  return getActiveBranchId() || 'all';
}

function mapProduct(
  id: string,
  data: Record<string, unknown>,
  scope: 'active' | 'default' = 'active',
): Product {
  const stock =
    scope === 'default'
      ? resolveVisibleStock(data, getDefaultBranchId(), getDefaultBranchId(), getKnownBranchIds())
      : resolveVisibleStock(data, getActiveBranchId(), getDefaultBranchId(), getKnownBranchIds());
  return {
    id,
    name: data.name as string,
    category: data.category as string,
    description: (data.description as string) || '',
    price: data.price as number,
    stock,
    stockByBranch:
      data.stockByBranch && typeof data.stockByBranch === 'object'
        ? (data.stockByBranch as Record<string, number>)
        : undefined,
    imageUrl: (data.imageUrl as string) || '',
    createdAt: (data.createdAt as Timestamp)?.toDate?.() ?? new Date(),
    updatedAt: (data.updatedAt as Timestamp)?.toDate?.() ?? new Date(),
    tiendanubeId: typeof data.tiendanubeId === 'number' ? data.tiendanubeId : undefined,
    tiendanubeVariantId:
      typeof data.tiendanubeVariantId === 'number' ? data.tiendanubeVariantId : undefined,
    hidden: data.hidden === true,
  };
}

function stockFieldsForWrite(
  stock: number,
  existing?: Record<string, unknown>,
  branchId = getStockBranchId(),
) {
  if (!branchId) return { stock };
  return buildBranchStockWrite(existing ?? {}, branchId, stock, getDefaultBranchId());
}

export async function getProducts(scope: 'active' | 'default' = 'active'): Promise<Product[]> {
  let brandId: string;
  try {
    brandId = requireBrandId();
  } catch {
    return [];
  }

  const branchKey = scope === 'default' ? 'default' : branchCacheKey();
  if (
    scope === 'active' &&
    productsCache &&
    productsCache.brandId === brandId &&
    productsCache.branchKey === branchKey &&
    Date.now() - productsCache.at < PRODUCTS_TTL_MS &&
    productsCache.data.length > 0
  ) {
    return productsCache.data;
  }

  if (scope === 'active' && productsInflight) return productsInflight;

  const load = (async () => {
    const docs = await listByBrand(COLLECTION, [orderBy('name')], brandId);
    const data = docs
      .map((d) => mapProduct(d.id, d.data(), scope))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (scope === 'active') {
      if (data.length > 0) {
        productsCache = { at: Date.now(), brandId, branchKey, data };
      } else {
        productsCache = null;
      }
    }
    return data;
  })();

  if (scope !== 'active') return load;

  productsInflight = load.finally(() => {
    productsInflight = null;
  });

  return productsInflight;
}

export function subscribeProducts(
  onData: (products: Product[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  let brandId: string;
  try {
    brandId = requireBrandId();
  } catch (error) {
    onError?.(error as Error);
    return () => {};
  }

  const q = query(collection(db, COLLECTION), where('brandId', '==', brandId), orderBy('name'));
  return onSnapshot(
    q,
    (snap) => {
      const data = snap.docs.map((d) => mapProduct(d.id, d.data()));
      if (data.length > 0) {
        productsCache = { at: Date.now(), brandId, branchKey: branchCacheKey(), data };
      }
      onData(data);
    },
    async () => {
      try {
        const docs = await listByBrand(COLLECTION, [orderBy('name')], brandId);
        const data = docs.map((d) => mapProduct(d.id, d.data()));
        if (data.length > 0) {
          productsCache = { at: Date.now(), brandId, branchKey: branchCacheKey(), data };
        }
        onData(data);
      } catch (error) {
        onError?.(error as Error);
      }
    }
  );
}

export async function getProduct(id: string): Promise<Product | null> {
  const snap = await getDoc(doc(db, COLLECTION, id));
  if (!snap.exists()) return null;
  return mapProduct(snap.id, snap.data());
}

export async function createProduct(
  data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
  imageFile?: File
): Promise<string> {
  let imageUrl = data.imageUrl;
  if (imageFile) {
    imageUrl = await uploadProductImage(imageFile);
  }
  const { stockByBranch: _ignored, ...rest } = data;
  const stockFields = stockFieldsForWrite(
    Number(data.stock) || 0,
    undefined,
    data.tiendanubeId ? getDefaultBranchId() : getStockBranchId(),
  );
  const docRef = await addDoc(
    collection(db, COLLECTION),
    withBrandFields({
      ...rest,
      ...stockFields,
      imageUrl,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  invalidateProductsCache();
  return docRef.id;
}

export async function updateProduct(
  id: string,
  data: Partial<Omit<Product, 'id' | 'createdAt' | 'updatedAt'>>,
  imageFile?: File
) {
  let imageUrl = data.imageUrl;
  if (imageFile) {
    imageUrl = await uploadProductImage(imageFile, id);
  }
  const { stock, stockByBranch: _ignored, ...rest } = data;
  const patch: Record<string, unknown> = {
    ...rest,
    ...(imageUrl !== undefined ? { imageUrl } : {}),
    updatedAt: serverTimestamp(),
  };
  if (typeof stock === 'number') {
    const snap = await getDoc(doc(db, COLLECTION, id));
    Object.assign(
      patch,
      stockFieldsForWrite(
        stock,
        snap.exists() ? snap.data() : undefined,
        data.tiendanubeId ? getDefaultBranchId() : getStockBranchId(),
      ),
    );
  }
  await updateDoc(doc(db, COLLECTION, id), patch);
  invalidateProductsCache();
}

export async function updateProductStock(
  id: string,
  stock: number,
  actor?: { userId: string; userName?: string; previousStock?: number; productName?: string }
) {
  const refDoc = doc(db, COLLECTION, id);
  const snap = await getDoc(refDoc);
  await updateDoc(refDoc, {
    ...stockFieldsForWrite(stock, snap.exists() ? snap.data() : undefined),
    updatedAt: serverTimestamp(),
  });
  invalidateProductsCache();

  if (actor?.userId) {
    await logAudit({
      action: 'stock_update',
      entityType: 'product',
      entityId: id,
      summary: `${actor.productName ?? 'Producto'}: stock ${actor.previousStock ?? '?'} → ${stock}`,
      userId: actor.userId,
      userName: actor.userName,
      meta: { previousStock: actor.previousStock, stock },
    });
  }
}

export async function deleteProduct(id: string) {
  await deleteDoc(doc(db, COLLECTION, id));
  invalidateProductsCache();
}

export async function deleteAllProducts(): Promise<number> {
  let totalDeleted = 0;

  while (true) {
    const docs = await listByBrand(COLLECTION);
    if (docs.length === 0) break;

    const batch = writeBatch(db);
    const chunk = docs.slice(0, 450);
    chunk.forEach((productDoc) => {
      batch.delete(productDoc.ref);
    });
    await batch.commit();
    totalDeleted += chunk.length;

    if (docs.length < 450) break;
  }

  invalidateProductsCache();
  return totalDeleted;
}

async function uploadProductImage(file: File, productId?: string): Promise<string> {
  const brandId = requireBrandId();
  const filename = `brands/${brandId}/products/${productId ?? Date.now()}.jpg`;
  const storageRef = ref(storage, filename);
  const contentType = file.type?.startsWith('image/') ? file.type : 'image/jpeg';
  await uploadBytes(storageRef, file, { contentType });
  return getDownloadURL(storageRef);
}

export async function searchProducts(products: Product[], term: string): Promise<Product[]> {
  const lower = term.toLowerCase().trim();
  if (!lower) return products;
  return products.filter(
    (p) =>
      p.name.toLowerCase().includes(lower) ||
      p.category.toLowerCase().includes(lower) ||
      p.description.toLowerCase().includes(lower)
  );
}
