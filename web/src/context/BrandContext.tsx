import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { Brand, Branch } from '@advance-coat/shared';
import {
  DEFAULT_BRAND_ID,
  evaluateBrandEntitlement,
  getPlanLimits,
  isBrandAdminRole,
  isSuperAdminRole,
  type BrandEntitlement,
  type PlanLimits,
} from '@advance-coat/shared';
import { useAuth } from './AuthContext';
import { getBrand } from '../services/brands';
import { ensureDefaultBranch, listBranches } from '../services/branches';
import {
  readStoredBranchId,
  setActiveBrandId,
  setActiveBrandMeta,
  setActiveBranchId,
  setBranchCatalog,
} from '../lib/brandScope';
import { invalidateProductsCache } from '../services/products';

const BRAND_SESSION_KEY = 'controlplus.activeBrandId';

function readStoredBrandId(): string | null {
  try {
    return sessionStorage.getItem(BRAND_SESSION_KEY);
  } catch {
    return null;
  }
}

function writeStoredBrandId(brandId: string | null) {
  try {
    if (brandId) sessionStorage.setItem(BRAND_SESSION_KEY, brandId);
    else sessionStorage.removeItem(BRAND_SESSION_KEY);
  } catch {
    // ignore (modo privado / storage bloqueado)
  }
}

interface BrandContextType {
  brand: Brand | null;
  branches: Branch[];
  activeBranch: Branch | null;
  /** null = todas (solo admin/dueño) */
  activeBranchId: string | null;
  loading: boolean;
  error: string | null;
  limits: PlanLimits;
  entitlement: BrandEntitlement;
  canWrite: boolean;
  isBrandAdmin: boolean;
  isSuperAdmin: boolean;
  refreshBrand: () => Promise<void>;
  setBranch: (branchId: string | null) => void;
  /** Super admin puede fijar temporalmente una marca para operar */
  enterBrand: (brandId: string) => Promise<void>;
  exitBrand: () => void;
}

const defaultLimits = getPlanLimits('starter');
const defaultEntitlement = evaluateBrandEntitlement({
  planId: 'starter',
  status: 'trial',
  billingExempt: true,
});

const BrandContext = createContext<BrandContextType>({
  brand: null,
  branches: [],
  activeBranch: null,
  activeBranchId: null,
  loading: false,
  error: null,
  limits: defaultLimits,
  entitlement: defaultEntitlement,
  canWrite: true,
  isBrandAdmin: false,
  isSuperAdmin: false,
  refreshBrand: async () => {},
  setBranch: () => {},
  enterBrand: async () => {},
  exitBrand: () => {},
});

export function BrandProvider({ children }: { children: React.ReactNode }) {
  const { profile, loading: authLoading } = useAuth();
  const [brand, setBrand] = useState<Brand | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [activeBranchIdState, setActiveBranchIdState] = useState<string | null>(null);
  // true hasta el primer resolve: evita redirigir a /platform en el primer paint
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overrideBrandId, setOverrideBrandId] = useState<string | null>(() => readStoredBrandId());

  const isSuperAdmin = isSuperAdminRole(profile?.role);
  const isBrandAdmin = isBrandAdminRole(profile?.role) || isSuperAdmin;

  const load = useCallback(async () => {
    if (authLoading) return;
    if (!profile) {
      setBrand(null);
      setBranches([]);
      setActiveBranchIdState(null);
      setActiveBrandId(null);
      setActiveBrandMeta(null);
      setActiveBranchId(null);
      setError(null);
      setLoading(false);
      return;
    }

    const superAdmin = isSuperAdminRole(profile.role);

    // Super admin: solo opera una marca si entró (override / sessionStorage).
    // Usuarios normales: brandId del perfil o Advance legacy.
    // El override solo aplica a superadmin (no contaminar otras cuentas).
    const brandId =
      (superAdmin ? overrideBrandId : null) ||
      profile.brandId ||
      (superAdmin ? null : DEFAULT_BRAND_ID);

    if (!brandId) {
      setBrand(null);
      setBranches([]);
      setActiveBranchIdState(null);
      setActiveBrandId(null);
      setActiveBrandMeta(null);
      setActiveBranchId(null);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const b = await getBrand(brandId);
      if (b) {
        setBrand(b);
        setActiveBrandId(b.id);
        setActiveBrandMeta({
          id: b.id,
          name: b.name,
          whatsapp: b.whatsapp,
          phone: b.phone,
          logoUrl: b.logoUrl,
          email: b.email,
        });
        // Mantener la marca visitada por superadmin tras un refresh.
        if (superAdmin && overrideBrandId === b.id) {
          writeStoredBrandId(b.id);
        }
        const defaultBranch = await ensureDefaultBranch(b.id);
        let list = await listBranches(b.id);
        if (list.length === 0) list = [defaultBranch];
        setBranches(list);
        setBranchCatalog(list);

        const stored = readStoredBranchId();
        const profileBranch = profile.branchId || null;
        const canPickAll = isBrandAdminRole(profile.role) || superAdmin;
        let nextBranch: string | null = null;
        if (!canPickAll) {
          nextBranch =
            (profileBranch && list.some((x) => x.id === profileBranch)
              ? profileBranch
              : null) ||
            list.find((x) => x.isDefault)?.id ||
            list[0]?.id ||
            null;
        } else if (stored && list.some((x) => x.id === stored)) {
          nextBranch = stored;
        } else if (profileBranch && list.some((x) => x.id === profileBranch)) {
          nextBranch = profileBranch;
        } else {
          nextBranch = list.find((x) => x.isDefault)?.id || list[0]?.id || null;
        }
        setActiveBranchIdState(nextBranch);
        setActiveBranchId(nextBranch);
        setError(null);
      } else if (!superAdmin) {
        // Mantener el brandId del perfil aunque el doc no exista aún
        setBrand(null);
        setBranches([]);
        setActiveBrandMeta({ id: brandId, name: brandId === DEFAULT_BRAND_ID ? 'Advance Coat' : brandId });
        setError(null);
      } else {
        setBrand(null);
        setBranches([]);
        setActiveBrandId(null);
        setActiveBrandMeta(null);
        setActiveBranchId(null);
        writeStoredBrandId(null);
        setOverrideBrandId(null);
        setError('No se encontró la marca');
      }
      invalidateProductsCache();
    } catch (err) {
      setBrand(null);
      setBranches([]);
      // No forzar Advance: empleados de otras marcas quedarían sin datos
      setActiveBrandId(superAdmin ? null : brandId);
      setActiveBrandMeta(
        superAdmin || !brandId
          ? null
          : { id: brandId, name: brandId === DEFAULT_BRAND_ID ? 'Advance Coat' : brandId }
      );
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [profile, authLoading, overrideBrandId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Solo limpiar al cerrar sesión. No tocar el storage mientras auth aún carga
  // (si no, un refresh borra la marca visitada y el superadmin cae en Advance).
  useEffect(() => {
    if (authLoading) return;
    if (!profile) {
      setOverrideBrandId(null);
      writeStoredBrandId(null);
      return;
    }
    // Override es solo para superadmin.
    if (!isSuperAdminRole(profile.role) && overrideBrandId) {
      setOverrideBrandId(null);
      writeStoredBrandId(null);
    }
  }, [authLoading, profile, overrideBrandId]);

  const enterBrand = useCallback(async (brandId: string) => {
    writeStoredBrandId(brandId);
    setOverrideBrandId(brandId);
    setLoading(true);
    setError(null);
    try {
      const b = await getBrand(brandId);
      if (!b) {
        writeStoredBrandId(null);
        setOverrideBrandId(null);
        setBrand(null);
        setBranches([]);
        setActiveBrandId(null);
        setActiveBrandMeta(null);
        setActiveBranchId(null);
        throw new Error('No se encontró la marca');
      }
      setBrand(b);
      setActiveBrandId(b.id);
      setActiveBrandMeta({
        id: b.id,
        name: b.name,
        whatsapp: b.whatsapp,
        phone: b.phone,
        logoUrl: b.logoUrl,
        email: b.email,
      });
      const defaultBranch = await ensureDefaultBranch(b.id);
      let list = await listBranches(b.id);
      if (list.length === 0) list = [defaultBranch];
      setBranches(list);
      setBranchCatalog(list);
      const nextBranch = list.find((x) => x.isDefault)?.id || list[0]?.id || null;
      setActiveBranchIdState(nextBranch);
      setActiveBranchId(nextBranch);
      invalidateProductsCache();
    } catch (err) {
      writeStoredBrandId(null);
      setOverrideBrandId(null);
      setBrand(null);
      setBranches([]);
      setActiveBrandId(null);
      setActiveBrandMeta(null);
      setActiveBranchId(null);
      const message = err instanceof Error ? err.message : 'No se pudo abrir la marca';
      setError(message);
      throw err instanceof Error ? err : new Error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  const exitBrand = useCallback(() => {
    writeStoredBrandId(null);
    setOverrideBrandId(null);
    setBrand(null);
    setBranches([]);
    setActiveBranchIdState(null);
    setActiveBrandId(null);
    setActiveBrandMeta(null);
    setActiveBranchId(null);
  }, []);

  const setBranch = useCallback(
    (branchId: string | null) => {
      if (!isBrandAdmin && branchId === null) return;
      if (branchId && !branches.some((b) => b.id === branchId)) return;
      setActiveBranchIdState(branchId);
      setActiveBranchId(branchId);
      invalidateProductsCache();
    },
    [branches, isBrandAdmin]
  );

  const entitlement = useMemo(
    () =>
      brand
        ? evaluateBrandEntitlement(brand)
        : defaultEntitlement,
    [brand]
  );

  const limits = useMemo(
    () => entitlement.limits,
    [entitlement]
  );

  const activeBranch = useMemo(
    () => branches.find((b) => b.id === activeBranchIdState) || null,
    [branches, activeBranchIdState]
  );

  const value = useMemo(
    () => ({
      brand,
      branches,
      activeBranch,
      activeBranchId: activeBranchIdState,
      loading,
      error,
      limits,
      entitlement,
      canWrite: entitlement.canWrite,
      isBrandAdmin,
      isSuperAdmin,
      refreshBrand: load,
      setBranch,
      enterBrand,
      exitBrand,
    }),
    [
      brand,
      branches,
      activeBranch,
      activeBranchIdState,
      loading,
      error,
      limits,
      entitlement,
      isBrandAdmin,
      isSuperAdmin,
      load,
      setBranch,
      enterBrand,
      exitBrand,
    ]
  );

  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export function useBrand() {
  return useContext(BrandContext);
}
