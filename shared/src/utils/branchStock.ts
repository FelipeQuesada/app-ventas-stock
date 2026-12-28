/** Stock por sucursal. `stock` sigue siendo el de la sucursal principal. */

export function readStockByBranch(data: Record<string, unknown> | null | undefined): Record<string, number> {
  const raw = data?.stockByBranch;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [branchId, value] of Object.entries(raw as Record<string, unknown>)) {
    const n = typeof value === 'number' ? value : Number(value);
    if (branchId && Number.isFinite(n)) out[branchId] = n;
  }
  return out;
}

export function resolveBranchStock(
  data: Record<string, unknown>,
  branchId: string | null | undefined,
  defaultBranchId: string | null | undefined,
): number {
  const legacy = typeof data.stock === 'number' ? data.stock : Number(data.stock) || 0;
  const map = readStockByBranch(data);
  const hasMap = Object.keys(map).length > 0;
  const target = branchId || defaultBranchId || null;

  if (!target) return legacy;
  if (Object.prototype.hasOwnProperty.call(map, target)) return map[target];
  if (!hasMap) return !defaultBranchId || target === defaultBranchId ? legacy : 0;
  if (defaultBranchId && target === defaultBranchId) return legacy;
  return 0;
}

export function resolveVisibleStock(
  data: Record<string, unknown>,
  branchId: string | null | undefined,
  defaultBranchId: string | null | undefined,
  branchIds: string[],
): number {
  if (branchId) return resolveBranchStock(data, branchId, defaultBranchId);
  if (branchIds.length <= 1) {
    return resolveBranchStock(data, defaultBranchId, defaultBranchId);
  }
  return branchIds.reduce(
    (sum, id) => sum + resolveBranchStock(data, id, defaultBranchId),
    0,
  );
}

export function buildBranchStockWrite(
  data: Record<string, unknown>,
  branchId: string,
  nextStock: number,
  defaultBranchId: string | null | undefined,
): { stock: number; stockByBranch: Record<string, number> } {
  const map = readStockByBranch(data);
  const legacy = typeof data.stock === 'number' ? data.stock : Number(data.stock) || 0;
  if (defaultBranchId && map[defaultBranchId] == null) {
    map[defaultBranchId] = legacy;
  }
  map[branchId] = nextStock;
  const principal = defaultBranchId || branchId;
  const stock = map[principal] ?? (branchId === principal ? nextStock : legacy);
  return { stock, stockByBranch: map };
}
