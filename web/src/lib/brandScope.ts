/** Marca activa en memoria para servicios Firestore / PDFs (seteada por BrandContext). */

type ActiveBrandMeta = {
  id: string;
  name: string;
  whatsapp?: string | null;
  phone?: string | null;
  logoUrl?: string | null;
  email?: string | null;
};

let activeBrandId: string | null = null;
let activeBrandMeta: ActiveBrandMeta | null = null;
/** null = todas las sucursales (solo dueño/admin). */
let activeBranchId: string | null = null;
let defaultBranchId: string | null = null;
let knownBranchIds: string[] = [];

const BRANCH_SESSION_KEY = 'controlplus.activeBranchId';

export function setActiveBrandId(brandId: string | null) {
  activeBrandId = brandId;
  if (!brandId) {
    activeBrandMeta = null;
    activeBranchId = null;
    defaultBranchId = null;
    knownBranchIds = [];
  } else if (activeBrandMeta && activeBrandMeta.id !== brandId) {
    activeBrandMeta = { id: brandId, name: activeBrandMeta.name };
  }
}

export function setActiveBranchId(branchId: string | null) {
  activeBranchId = branchId;
  try {
    if (branchId) sessionStorage.setItem(BRANCH_SESSION_KEY, branchId);
    else sessionStorage.removeItem(BRANCH_SESSION_KEY);
  } catch {
    // ignore
  }
}

export function readStoredBranchId(): string | null {
  try {
    return sessionStorage.getItem(BRANCH_SESSION_KEY);
  } catch {
    return null;
  }
}

export function getActiveBranchId(): string | null {
  return activeBranchId;
}

export function setBranchCatalog(branches: { id: string; isDefault?: boolean }[]) {
  knownBranchIds = branches.map((b) => b.id);
  defaultBranchId = branches.find((b) => b.isDefault)?.id || branches[0]?.id || null;
}

export function getDefaultBranchId(): string | null {
  return defaultBranchId;
}

export function getKnownBranchIds(): string[] {
  return knownBranchIds;
}

/** Sucursal cuyo stock se mueve. Si la vista es "todas", usa la principal. */
export function getStockBranchId(): string | null {
  return activeBranchId || defaultBranchId;
}

export function requireBranchId(): string {
  if (!activeBranchId) {
    throw new Error('No hay sucursal activa. Elegí una sucursal para operar.');
  }
  return activeBranchId;
}

export function setActiveBrandMeta(meta: ActiveBrandMeta | null) {
  activeBrandMeta = meta;
  activeBrandId = meta?.id ?? null;
}

export function getActiveBrandId(): string | null {
  return activeBrandId;
}

export function getActiveBrandName(fallback = 'Advance Coat'): string {
  return activeBrandMeta?.name?.trim() || fallback;
}

export function getActiveBrandWhatsapp(): string | null {
  const wa = activeBrandMeta?.whatsapp?.trim() || activeBrandMeta?.phone?.trim() || '';
  return wa || null;
}

export function getActiveBrandLogoUrl(): string | null {
  return activeBrandMeta?.logoUrl?.trim() || null;
}

export function getActiveBrandEmail(): string | null {
  return activeBrandMeta?.email?.trim() || null;
}

export function requireBrandId(): string {
  if (!activeBrandId) {
    throw new Error('No hay marca activa. Volvé a iniciar sesión.');
  }
  return activeBrandId;
}
