import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Brand, Branch } from '@advance-coat/shared';
import {
  DEFAULT_BRAND_ID,
  evaluateBrandEntitlement,
  getPlanLimits,
  type BrandEntitlement,
  type PlanLimits,
} from '@advance-coat/shared';
import { isBrandAdminRole, isSuperAdminRole } from '@/types';
import { useAuth } from './AuthContext';
import { getBrand } from '@/services/brands';
import { ensureDefaultBranch, listBranches } from '@/services/branches';
import {
  setActiveBrandId,
  setActiveBranchId,
  setBranchCatalog,
} from '@/lib/brandScope';
import { invalidateProductsCache } from '@/services/products';

const BRAND_STORAGE_KEY = 'controlplus.activeBrandId';

interface BrandContextType {
  brand: Brand | null;
  branches: Branch[];
  activeBranchId: string | null;
  loading: boolean;
  limits: PlanLimits;
  entitlement: BrandEntitlement;
  canWrite: boolean;
  isBrandAdmin: boolean;
  isSuperAdmin: boolean;
  setBranch: (branchId: string | null) => void;
  refreshBrand: () => Promise<void>;
  enterBrand: (brandId: string) => Promise<void>;
  exitBrand: () => Promise<void>;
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
  activeBranchId: null,
  loading: false,
  limits: defaultLimits,
  entitlement: defaultEntitlement,
  canWrite: true,
  isBrandAdmin: false,
  isSuperAdmin: false,
  setBranch: () => {},
  refreshBrand: async () => {},
  enterBrand: async () => {},
  exitBrand: async () => {},
});

export function BrandProvider({ children }: { children: React.ReactNode }) {
  const { profile, loading: authLoading } = useAuth();
  const [brand, setBrand] = useState<Brand | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [activeBranchIdState, setActiveBranchIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [overrideBrandId, setOverrideBrandId] = useState<string | null>(null);
  const [scopeReady, setScopeReady] = useState(false);

  const isSuperAdmin = isSuperAdminRole(profile?.role);
  const isBrandAdmin = isBrandAdminRole(profile?.role) || isSuperAdmin;

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(BRAND_STORAGE_KEY)
      .then((id) => {
        if (!cancelled) {
          setOverrideBrandId(id);
          setScopeReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) setScopeReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    if (authLoading || !scopeReady) return;
    if (!profile) {
      setBrand(null);
      setBranches([]);
      setActiveBranchIdState(null);
      setActiveBrandId(null);
      setActiveBranchId(null);
      setBranchCatalog([]);
      setLoading(false);
      return;
    }

    const superAdmin = isSuperAdminRole(profile.role);
    const brandId = superAdmin
      ? overrideBrandId
      : profile.brandId || DEFAULT_BRAND_ID;
    if (!brandId) {
      setBrand(null);
      setActiveBrandId(null);
      setLoading(false);
      return;
    }

    setActiveBrandId(brandId);
    setLoading(true);
    try {
      const b = await getBrand(brandId);
      if (b) {
        setBrand(b);
        setActiveBrandId(b.id);
        try {
          const defaultBranch = await ensureDefaultBranch(b.id);
          let list = await listBranches(b.id);
          if (list.length === 0) list = [defaultBranch];
          setBranches(list);
          setBranchCatalog(list);
          const profileBranch = profile.branchId || null;
          const nextBranch =
            (profileBranch && list.some((x) => x.id === profileBranch) ? profileBranch : null) ||
            list.find((x) => x.isDefault)?.id ||
            list[0]?.id ||
            null;
          setActiveBranchIdState(nextBranch);
          setActiveBranchId(nextBranch);
        } catch {
          void ensureDefaultBranch(b.id).catch(() => undefined);
        }
      } else if (superAdmin) {
        setBrand(null);
        setBranches([]);
        setActiveBrandId(null);
        setActiveBranchId(null);
        setBranchCatalog([]);
        setOverrideBrandId(null);
        await AsyncStorage.removeItem(BRAND_STORAGE_KEY);
      } else {
        // Mantener brandId del perfil (no forzar Advance: deja a empleados sin datos)
        setBrand(null);
        setActiveBrandId(brandId);
      }
      invalidateProductsCache();
    } catch {
      setActiveBrandId(brandId);
      setBrand(null);
    } finally {
      setLoading(false);
    }
  }, [profile, authLoading, scopeReady, overrideBrandId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (authLoading || !scopeReady) return;
    if (!profile) {
      setOverrideBrandId(null);
      void AsyncStorage.removeItem(BRAND_STORAGE_KEY);
      return;
    }
    if (!isSuperAdminRole(profile.role) && overrideBrandId) {
      setOverrideBrandId(null);
      void AsyncStorage.removeItem(BRAND_STORAGE_KEY);
    }
  }, [authLoading, profile, overrideBrandId, scopeReady]);

  const enterBrand = useCallback(async (brandId: string) => {
    setLoading(true);
    try {
      const b = await getBrand(brandId);
      if (!b) throw new Error('No se encontró la marca');
      await AsyncStorage.setItem(BRAND_STORAGE_KEY, brandId);
      setOverrideBrandId(brandId);
      setBrand(b);
      setActiveBrandId(b.id);
      try {
        const defaultBranch = await ensureDefaultBranch(b.id);
        let list = await listBranches(b.id);
        if (list.length === 0) list = [defaultBranch];
        setBranches(list);
        setBranchCatalog(list);
        const nextBranch = list.find((x) => x.isDefault)?.id || list[0]?.id || null;
        setActiveBranchIdState(nextBranch);
        setActiveBranchId(nextBranch);
      } catch {
        // Seguir igual: el panel de la marca no depende de crear la sucursal.
      }
      invalidateProductsCache();
    } catch (err) {
      await AsyncStorage.removeItem(BRAND_STORAGE_KEY);
      setOverrideBrandId(null);
      setBrand(null);
      setActiveBrandId(null);
      throw err instanceof Error ? err : new Error('No se pudo abrir la marca');
    } finally {
      setLoading(false);
    }
  }, []);

  const exitBrand = useCallback(async () => {
    await AsyncStorage.removeItem(BRAND_STORAGE_KEY);
    setOverrideBrandId(null);
    setBrand(null);
    setBranches([]);
    setActiveBranchIdState(null);
    setActiveBrandId(null);
    setActiveBranchId(null);
    setBranchCatalog([]);
    invalidateProductsCache();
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
    () => (brand ? evaluateBrandEntitlement(brand) : defaultEntitlement),
    [brand]
  );

  const value = useMemo(
    () => ({
      brand,
      branches,
      activeBranchId: activeBranchIdState,
      loading: loading || !scopeReady,
      limits: entitlement.limits,
      entitlement,
      canWrite: entitlement.canWrite,
      isBrandAdmin,
      isSuperAdmin,
      setBranch,
      refreshBrand: load,
      enterBrand,
      exitBrand,
    }),
    [brand, branches, activeBranchIdState, loading, scopeReady, entitlement, isBrandAdmin, isSuperAdmin, load, enterBrand, exitBrand, setBranch]
  );

  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export function useBrand() {
  return useContext(BrandContext);
}
