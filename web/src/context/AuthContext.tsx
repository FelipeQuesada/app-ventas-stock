import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { DEFAULT_BRAND_ID, type UserProfile } from '@advance-coat/shared';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { app, auth, db } from '../lib/firebase';
import {
  completeGoogleRedirect,
  getUserProfile,
  repairOwnerProfileIfMissing,
  signOutUser,
} from '../services/auth';

async function ensureAuthClaims(firebaseUser: User) {
  try {
    const token = await firebaseUser.getIdTokenResult();
    const hasBrandClaim =
      token.claims.brandId != null ||
      token.claims.role === 'super_admin' ||
      (typeof token.claims.email === 'string' &&
        token.claims.email.toLowerCase() === 'felimq09@gmail.com');
    if (!hasBrandClaim) {
      const fns = getFunctions(app, 'southamerica-east1');
      await httpsCallable(fns, 'refreshMyClaims')({});
    }
    // Fuerza token fresco (claims nuevos tras approve / repair)
    await firebaseUser.getIdToken(true);
  } catch (err) {
    console.warn('No se pudieron refrescar claims:', err);
  }
}

interface AuthContextType {
  user: User | null;
  /** Flag separado: el User de Firebase se muta in-place al hacer reload(). */
  emailVerified: boolean;
  profile: UserProfile | null;
  loading: boolean;
  profileError: string | null;
  refreshProfile: () => Promise<void>;
  /** Recarga el usuario de Auth (p. ej. tras confirmar email) y fuerza re-render. */
  refreshUser: () => Promise<User | null>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  emailVerified: false,
  profile: null,
  loading: true,
  profileError: null,
  refreshProfile: async () => {},
  refreshUser: async () => null,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadProfile = useCallback(async (firebaseUser: User) => {
    try {
      let p = await getUserProfile(firebaseUser.uid);
      if (!p) {
        // Registro a medias / carrera: reparar dueño si hay marca
        p = await repairOwnerProfileIfMissing(firebaseUser);
      }
      setProfileError(null);
      // Pendientes de aprobación pueden quedarse logueados (pantalla de espera)
      if (p && p.active === false && !p.pendingApproval) {
        await signOutUser();
        setProfile(null);
        return;
      }
      // Legacy / marca huérfana → Advance
      if (p && p.role !== 'super_admin') {
        let nextBrandId = p.brandId ?? null;
        if (!nextBrandId) {
          nextBrandId = DEFAULT_BRAND_ID;
        } else if (nextBrandId !== DEFAULT_BRAND_ID) {
          try {
            const brandSnap = await getDoc(doc(db, 'brands', nextBrandId));
            if (!brandSnap.exists()) nextBrandId = DEFAULT_BRAND_ID;
          } catch {
            // si no se puede leer, no forzar cambio acá
          }
        }
        if (nextBrandId !== p.brandId) {
          try {
            await updateDoc(doc(db, 'users', p.uid), { brandId: nextBrandId });
          } catch (err) {
            console.warn('No se pudo sellar/reparar brandId:', err);
          }
          p = { ...p, brandId: nextBrandId };
        }
      }
      await ensureAuthClaims(firebaseUser);
      setProfile(p);
    } catch (error) {
      console.error('Error loading profile:', error);
      const code = (error as { code?: string })?.code;
      const message = (error as { message?: string })?.message;
      setProfileError(code ? `${code}${message ? ` — ${message}` : ''}` : (message ?? 'error desconocido'));
      setProfile(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(user);
  }, [user, loadProfile]);

  const refreshUser = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      setUser(null);
      setEmailVerified(false);
      return null;
    }
    await current.reload();
    await current.getIdToken(true);
    const fresh = auth.currentUser;
    setUser(fresh);
    setEmailVerified(Boolean(fresh?.emailVerified));
    return fresh;
  }, []);

  useEffect(() => {
    void completeGoogleRedirect().catch((err) => {
      console.warn('No se pudo completar el ingreso con Google:', err);
    });
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setLoading(true);
      setUser(firebaseUser);
      setEmailVerified(Boolean(firebaseUser?.emailVerified));
      if (firebaseUser) {
        await loadProfile(firebaseUser);
      } else {
        setProfile(null);
        setProfileError(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, [loadProfile]);

  return (
    <AuthContext.Provider
      value={{
        user,
        emailVerified,
        profile,
        loading,
        profileError,
        refreshProfile,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
