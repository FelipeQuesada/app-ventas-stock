/** Marca activa en memoria para servicios Firestore (seteada por BrandContext). */

let activeBrandId: string | null = null;
let activeBranchId: string | null = null;
let defaultBranchId: string | null = null;
let knownBranchIds: string[] = [];

export function setActiveBrandId(brandId: string | null) {
  activeBrandId = brandId;
  if (!brandId) {
    activeBranchId = null;
    defaultBranchId = null;
    knownBranchIds = [];
  }
}

export function getActiveBrandId(): string | null {
  return activeBrandId;
}

export function requireBrandId(): string {
  if (!activeBrandId) {
    throw new Error('No hay marca activa. Volvé a iniciar sesión.');
  }
  return activeBrandId;
}

export function setActiveBranchId(branchId: string | null) {
  activeBranchId = branchId;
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

export function getStockBranchId(): string | null {
  return activeBranchId || defaultBranchId;
}
