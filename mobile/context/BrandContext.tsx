import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { Brand } from '@advance-coat/shared';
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
import { setActiveBrandId } from '@/lib/brandScope';
import { invalidateProductsCache } from '@/services/products';

interface BrandContextType {
  brand: Brand | null;
  loading: boolean;
  limits: PlanLimits;
  entitlement: BrandEntitlement;
  canWrite: boolean;
  isBrandAdmin: boolean;
  isSuperAdmin: boolean;
  refreshBrand: () => Promise<void>;
}

const defaultLimits = getPlanLimits('starter');
const defaultEntitlement = evaluateBrandEntitlement({
  planId: 'starter',
  status: 'trial',
  billingExempt: true,
});

const BrandContext = createContext<BrandContextType>({
  brand: null,
  loading: false,
  limits: defaultLimits,
  entitlement: defaultEntitlement,
  canWrite: true,
  isBrandAdmin: false,
  isSuperAdmin: false,
  refreshBrand: async () => {},
});

export function BrandProvider({ children }: { children: React.ReactNode }) {
  const { profile, loading: authLoading } = useAuth();
  const [brand, setBrand] = useState<Brand | null>(null);
  const [loading, setLoading] = useState(false);

  const isSuperAdmin = isSuperAdminRole(profile?.role);
  const isBrandAdmin = isBrandAdminRole(profile?.role) || isSuperAdmin;

  const load = useCallback(async () => {
    if (authLoading) return;
    if (!profile) {
      setBrand(null);
      setActiveBrandId(null);
      return;
    }

    const brandId =
      profile.brandId ||
      (isSuperAdminRole(profile.role) ? null : DEFAULT_BRAND_ID);
    if (!brandId) {
      setBrand(null);
      setActiveBrandId(null);
      return;
    }

    setLoading(true);
    try {
      const b = await getBrand(brandId);
      if (b) {
        setBrand(b);
        setActiveBrandId(b.id);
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
  }, [profile, authLoading]);

  useEffect(() => {
    void load();
  }, [load]);

  const entitlement = useMemo(
    () => (brand ? evaluateBrandEntitlement(brand) : defaultEntitlement),
    [brand]
  );

  const value = useMemo(
    () => ({
      brand,
      loading,
      limits: entitlement.limits,
      entitlement,
      canWrite: entitlement.canWrite,
      isBrandAdmin,
      isSuperAdmin,
      refreshBrand: load,
    }),
    [brand, loading, entitlement, isBrandAdmin, isSuperAdmin, load]
  );

  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export function useBrand() {
  return useContext(BrandContext);
}
