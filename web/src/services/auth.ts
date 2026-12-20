import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  updatePassword,
  getAuth,
  type ActionCodeSettings,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import type { UserProfile, UserRole, BrandRole } from '@advance-coat/shared';
import {
  DEFAULT_BRAND_ID,
  isSuperAdminEmail,
  getPlanLimits,
} from '@advance-coat/shared';
import { auth, db, firebaseConfig } from '../lib/firebase';
import { logAudit } from './audit';
import {
  createBrand,
  getBrand,
  getBrandByInviteCode,
  isSlugAvailable,
  slugifyBrandName,
  ensureLegacyAdvanceBrand,
  findBrandByOwnerUid,
} from './brands';
import { requireBrandId, getActiveBrandId } from '../lib/brandScope';

export function getAuthErrorMessage(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  const message = (error as { message?: string })?.message ?? '';

  switch (code) {
    case 'auth/email-already-in-use':
    case 'auth/already-registered':
      return 'Ese email ya está registrado. Iniciá sesión con esa cuenta. Para crear otra marca usá un email distinto.';
    case 'auth/invalid-email':
      return 'El email no es válido.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/register-password-mismatch':
      return 'Ese email ya está registrado, pero la contraseña no coincide. Iniciá sesión o recuperá la contraseña. Para otra marca usá otro email.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email o contraseña incorrectos. Revisá el email o usá "¿Olvidaste tu contraseña?".';
    case 'permission-denied':
      return 'Firestore bloqueó el acceso. Publicá las reglas actualizadas en Firebase Console.';
    case 'unavailable':
    case 'failed-precondition':
      return 'Firestore no está disponible. Verificá que creaste la base de datos en Firebase Console.';
    case 'auth/not-authorized':
    case 'auth/user-disabled-app':
    case 'auth/pending-approval':
    case 'auth/invalid-invite':
    case 'auth/brand-suspended':
    case 'auth/owner-password-mismatch':
      return message || 'Tu usuario no tiene acceso. Contactá al administrador.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Cerraste el ingreso con Google.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana de Google. Permití ventanas emergentes e intentá de nuevo.';
    case 'auth/unauthorized-domain':
      return 'Este dominio todavía no está autorizado para entrar con Google.';
    case 'auth/operation-not-allowed':
      return 'El ingreso con Google todavía no está activado.';
    case 'auth/account-exists-with-different-credential':
      return 'Ese email ya tiene una cuenta con contraseña. Iniciá sesión con email y contraseña.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos fallidos. Esperá unos minutos y probá de nuevo.';
    default:
      if (message.includes('Firestore')) {
        return `Error de base de datos: ${message}`;
      }
      return message || 'Ocurrió un error. Intentá de nuevo.';
  }
}

function accessError(code: string, message: string) {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

function mapProfile(
  uid: string,
  data: Record<string, unknown>,
  authEmail?: string | null
): UserProfile {
  const email = (data.email as string) || authEmail || '';
  let role = data.role as UserRole;
  if (isSuperAdminEmail(email) || isSuperAdminEmail(authEmail)) {
    role = 'super_admin';
  }
  const pendingApproval = data.pendingApproval === true;
  return {
    uid,
    email,
    name: data.name as string,
    role,
    brandId: (data.brandId as string | null | undefined) ?? null,
    branchId: (data.branchId as string | null | undefined) ?? null,
    photoUrl: (data.photoUrl as string) || undefined,
    pendingApproval,
    // Pendientes quedan inactivos hasta que el admin valide
    active: pendingApproval ? false : data.active !== false,
    createdAt: (data.createdAt as { toDate?: () => Date })?.toDate?.(),
  };
}

export async function signIn(email: string, password: string) {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  let profile: UserProfile | null;
  try {
    profile = await getUserProfile(result.user.uid);
    if (!profile) profile = await repairOwnerProfileIfMissing(result.user);
  } catch (err) {
    await signOut(auth);
    throw err;
  }
  if (!profile) {
    // Super admin sin perfil: lo creamos
    if (isSuperAdminEmail(result.user.email)) {
      await setDoc(doc(db, 'users', result.user.uid), {
        email: result.user.email,
        name: 'Super Admin',
        role: 'super_admin',
        brandId: null,
        active: true,
        createdAt: serverTimestamp(),
      });
      await ensureLegacyAdvanceBrand(result.user.uid).catch(() => undefined);
      return result.user;
    }
    await signOut(auth);
    throw accessError(
      'auth/not-authorized',
      'Tu cuenta no tiene acceso. Pedile al administrador que te cree el usuario.'
    );
  }
  if (profile.pendingApproval) {
    // Puede entrar a la app en modo “esperando aprobación”
    return result.user;
  }

  if (profile.active === false) {
    await signOut(auth);
    throw accessError(
      'auth/user-disabled-app',
      'Tu usuario está desactivado. Contactá al administrador.'
    );
  }

  // Auto-promover / sellar super admin (rules también miran token email)
  if (isSuperAdminEmail(profile.email) || isSuperAdminEmail(result.user.email)) {
    const patch: Record<string, unknown> = {
      email: (result.user.email || profile.email || '').toLowerCase(),
      role: 'super_admin',
      active: true,
      pendingApproval: false,
    };
    try {
      await updateDoc(doc(db, 'users', profile.uid), patch);
    } catch (err) {
      console.warn('No se pudo sellar super_admin en login:', err);
    }
    profile = {
      ...profile,
      email: String(patch.email),
      role: 'super_admin',
      active: true,
      pendingApproval: false,
    };
  }

  // Legacy: usuarios sin brandId → Advance
  if (profile.role !== 'super_admin' && !profile.brandId) {
    try {
      await updateDoc(doc(db, 'users', profile.uid), { brandId: DEFAULT_BRAND_ID });
      profile = { ...profile, brandId: DEFAULT_BRAND_ID };
    } catch (err) {
      console.warn('No se pudo sellar brandId en login:', err);
      profile = { ...profile, brandId: DEFAULT_BRAND_ID };
    }
    if (profile.role === 'admin' || profile.role === 'owner' || isSuperAdminEmail(profile.email)) {
      await ensureLegacyAdvanceBrand(profile.uid).catch(() => undefined);
    }
  }

  if (profile.role !== 'super_admin' && profile.brandId) {
    try {
      const brand = await getBrand(profile.brandId);
      if (brand?.status === 'suspended') {
        await signOut(auth);
        throw accessError(
          'auth/brand-suspended',
          'Esta marca está suspendida. Contactá a soporte Control+.'
        );
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/brand-suspended') throw err;
      console.warn('No se pudo leer la marca en login:', err);
    }
  }

  return result.user;
}

async function finishGoogleSession(user: User) {
  let profile = await getUserProfile(user.uid);
  if (!profile) profile = await repairOwnerProfileIfMissing(user);
  if (!profile && isSuperAdminEmail(user.email)) {
    await setDoc(doc(db, 'users', user.uid), {
      email: user.email,
      name: user.displayName || 'Super Admin',
      role: 'super_admin',
      brandId: null,
      active: true,
      createdAt: serverTimestamp(),
    });
    profile = await getUserProfile(user.uid);
  }

  if (profile?.active === false && !profile.pendingApproval) {
    await signOut(auth);
    throw accessError('auth/user-disabled-app', 'Tu usuario está desactivado.');
  }

  return { user, profile };
}

function googleProvider() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

/** Entra con Google. Si todavía no tiene marca, deja la sesión para completar el alta. */
export async function signInWithGoogle() {
  const provider = googleProvider();
  try {
    const result = await signInWithPopup(auth, provider);
    return finishGoogleSession(result.user);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return { user: auth.currentUser, profile: null };
    }
    throw err;
  }
}

/** Completa el ingreso si Google volvió por redirección. */
export async function completeGoogleRedirect() {
  const result = await getRedirectResult(auth);
  if (!result?.user) return null;
  return finishGoogleSession(result.user);
}

export async function signOutUser() {
  await signOut(auth);
}

export async function resetPassword(email: string) {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function changeUserPassword(newPassword: string) {
  const user = auth.currentUser;
  if (!user) throw new Error('No hay sesión activa');
  await updatePassword(user, newPassword);
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  return mapProfile(uid, snap.data(), auth.currentUser?.email);
}

function belongsToBrand(user: UserProfile, brandId: string): boolean {
  if (user.role === 'super_admin') return false;
  if (user.brandId === brandId) return true;
  // Legacy Advance: sin brandId se considera de Advance
  if (!user.brandId && brandId === DEFAULT_BRAND_ID) return true;
  return false;
}

export async function listUsers(brandId?: string): Promise<UserProfile[]> {
  const bid = brandId ?? getActiveBrandId() ?? undefined;
  if (bid) {
    try {
      const q = query(collection(db, 'users'), where('brandId', '==', bid), orderBy('name'));
      const snap = await getDocs(q);
      const listed = snap.docs
        .map((d) => mapProfile(d.id, d.data()))
        .filter((u) => u.role !== 'super_admin');

      // Incluir legacy sin brandId cuando se pide Advance
      if (bid === DEFAULT_BRAND_ID) {
        const all = await getDocs(collection(db, 'users'));
        const legacy = all.docs
          .map((d) => mapProfile(d.id, d.data()))
          .filter((u) => belongsToBrand(u, bid) && !listed.some((x) => x.uid === u.uid));
        return [...listed, ...legacy].sort((a, b) => a.name.localeCompare(b.name, 'es'));
      }
      return listed;
    } catch {
      const all = await getDocs(query(collection(db, 'users'), orderBy('name')));
      return all.docs
        .map((d) => mapProfile(d.id, d.data()))
        .filter((u) => belongsToBrand(u, bid));
    }
  }

  const snap = await getDocs(query(collection(db, 'users'), orderBy('name')));
  return snap.docs
    .map((d) => mapProfile(d.id, d.data()))
    .filter((u) => u.role !== 'super_admin');
}

export async function createUserProfile(
  user: User,
  name: string,
  role: UserRole = 'employee',
  brandId?: string | null,
  branchId?: string | null
) {
  await setDoc(doc(db, 'users', user.uid), {
    email: user.email ?? '',
    name,
    role,
    brandId: brandId === undefined ? null : brandId,
    branchId: branchId === undefined ? null : branchId,
    active: true,
    createdAt: serverTimestamp(),
  });
}

export async function ensureUserProfile(user: User, name?: string): Promise<UserProfile> {
  const existing = await getUserProfile(user.uid);
  if (existing) return existing;

  const fallbackName =
    name?.trim() ||
    user.displayName ||
    user.email?.split('@')[0] ||
    'Usuario';

  if (isSuperAdminEmail(user.email)) {
    await createUserProfile(user, fallbackName, 'super_admin', null);
  } else {
    await createUserProfile(user, fallbackName, 'employee', DEFAULT_BRAND_ID);
  }
  const profile = await getUserProfile(user.uid);
  if (!profile) {
    throw new Error('No se pudo crear el perfil en Firestore');
  }
  return profile;
}

/**
 * Registro público de marca + dueño.
 * - starter → trial 3 meses (sin cobro)
 * - pro/enterprise → past_due hasta el primer pago de Mercado Pago
 */
export async function registerBrandOwner(input: {
  email: string;
  password: string;
  ownerName: string;
  brandName: string;
  planId?: 'starter' | 'pro' | 'enterprise';
  phone?: string;
  cuit?: string;
  businessType?: string;
  sellingStatus?: string;
  salesChannels?: string[];
}): Promise<{ user: User; brandId: string; planId: 'starter' | 'pro' | 'enterprise' }> {
  const brandName = input.brandName.trim();
  if (brandName.length < 2) {
    throw accessError('auth/invalid-email', 'El nombre de la marca es demasiado corto.');
  }

  const email = input.email.trim().toLowerCase();
  let user = auth.currentUser;

  if (!user) {
    try {
      const result = await createUserWithEmailAndPassword(auth, email, input.password);
      user = result.user;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      // Auth quedó de un intento anterior: entrar y completar marca/perfil
      if (code === 'auth/email-already-in-use') {
        try {
          const signed = await signInWithEmailAndPassword(auth, email, input.password);
          user = signed.user;
        } catch (signErr) {
          const signCode = (signErr as { code?: string })?.code;
          if (
            signCode === 'auth/invalid-credential' ||
            signCode === 'auth/wrong-password' ||
            signCode === 'auth/user-not-found'
          ) {
            throw accessError(
              'auth/register-password-mismatch',
              'Ese email ya está registrado, pero la contraseña no coincide. Iniciá sesión o recuperá la contraseña. Para otra marca usá otro email.'
            );
          }
          throw signErr;
        }
        const existing = await getUserProfile(user.uid);
        if (existing?.brandId) {
          // Ya es empleado/dueño de una marca (p. ej. Advance): no crear otra con el mismo email.
          await signOut(auth);
          throw accessError(
            'auth/already-registered',
            'Ese email ya está registrado. Iniciá sesión con esa cuenta. Para crear otra marca usá un email distinto.'
          );
        }
        const owned = await findBrandByOwnerUid(user.uid);
        if (owned) {
          const repaired = await repairOwnerProfileIfMissing(user);
          if (repaired?.brandId) {
            await signOut(auth);
            throw accessError(
              'auth/already-registered',
              'Ese email ya está registrado. Iniciá sesión con esa cuenta. Para crear otra marca usá un email distinto.'
            );
          }
        }
      } else {
        throw err;
      }
    }
  }

  if (!user) throw new Error('No se pudo crear la sesión');

  const selectedPlan: 'starter' | 'pro' | 'enterprise' =
    input.planId === 'enterprise'
      ? 'enterprise'
      : input.planId === 'pro'
        ? 'pro'
        : 'starter';
  const isPaidSignup = selectedPlan === 'pro' || selectedPlan === 'enterprise';

  // Ya tiene perfil completo
  const already = await getUserProfile(user.uid);
  if (already?.brandId) {
    return { user, brandId: already.brandId, planId: selectedPlan };
  }

  // Marca huérfana del mismo dueño
  const owned = await findBrandByOwnerUid(user.uid);
  if (owned) {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        email: (user.email ?? email).toLowerCase(),
        name: input.ownerName.trim(),
        role: 'owner',
        brandId: owned.id,
        active: true,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
    return { user, brandId: owned.id, planId: selectedPlan };
  }

  let slug = slugifyBrandName(brandName);
  try {
    const available = await isSlugAvailable(slug);
    if (!available) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  } catch {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const brand = await createBrand({
    name: brandName,
    slug,
    ownerUid: user.uid,
    planId: selectedPlan,
    status: isPaidSignup ? 'past_due' : 'trial',
    phone: input.phone,
    email,
    cuit: input.cuit,
    businessType: input.businessType,
    sellingStatus: input.sellingStatus,
    salesChannels: input.salesChannels,
  });

  // Primero el perfil (las rules de sucursales necesitan al dueño en /users)
  await setDoc(doc(db, 'users', user.uid), {
    email: (user.email ?? email).toLowerCase(),
    name: input.ownerName.trim(),
    role: 'owner',
    brandId: brand.id,
    active: true,
    createdAt: serverTimestamp(),
  });

  let branchId: string | null = null;
  try {
    const { ensureDefaultBranch } = await import('./branches');
    const defaultBranch = await ensureDefaultBranch(brand.id);
    branchId = defaultBranch.id;
    await setDoc(
      doc(db, 'users', user.uid),
      { branchId: defaultBranch.id },
      { merge: true }
    );
  } catch {
    // No bloquear el alta si aún faltan rules de branches publicadas
  }

  try {
    if (!user.emailVerified) {
      await sendEmailVerification(user, getVerificationActionCodeSettings());
    }
  } catch {
    // No bloquear el alta si falla el correo; AuthGate pedirá reenvío.
  }

  const profile = await getUserProfile(user.uid);
  if (!profile) {
    throw new Error('La marca se creó pero no pudimos leer tu perfil. Tocá reintentar o recargá.');
  }

  void branchId;
  return { user, brandId: brand.id, planId: selectedPlan };
}

/** Tras verificar, Firebase redirige de vuelta a la app (dominio autorizado en Console). */
function getVerificationActionCodeSettings(): ActionCodeSettings {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://controlmas.com.ar';
  return {
    url: `${origin}/app`,
    handleCodeInApp: false,
  };
}

export async function resendVerificationEmail(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('No hay sesión activa.');
  if (user.emailVerified) return;
  await sendEmailVerification(user, getVerificationActionCodeSettings());
}

/** Empleado se registra con el código de la marca y queda pendiente de aprobación. */
export async function registerEmployeeWithInviteCode(input: {
  email: string;
  password: string;
  name: string;
  inviteCode: string;
}): Promise<{ user: User; brandId: string; brandName: string }> {
  const email = input.email.trim().toLowerCase();
  let user = auth.currentUser;

  // Auth primero: la búsqueda del código en brands requiere sesión
  if (!user) {
    try {
      const result = await createUserWithEmailAndPassword(auth, email, input.password);
      user = result.user;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/email-already-in-use') {
        const signed = await signInWithEmailAndPassword(auth, email, input.password);
        user = signed.user;
      } else {
        throw err;
      }
    }
  }

  if (!user) throw new Error('No se pudo crear la sesión');

  const already = await getUserProfile(user.uid);
  if (already?.brandId) {
    if (already.pendingApproval) {
      const known = await getBrand(already.brandId);
      return {
        user,
        brandId: already.brandId,
        brandName: known?.name ?? 'tu marca',
      };
    }
    await signOut(auth);
    throw accessError(
      'auth/email-already-in-use',
      'Ese email ya está registrado. Probá iniciar sesión.'
    );
  }

  const brand = await getBrandByInviteCode(input.inviteCode);
  if (!brand?.inviteCode) {
    await signOut(auth);
    throw accessError(
      'auth/invalid-invite',
      'Código de marca inválido. Pedile el código actualizado a tu administrador.'
    );
  }
  if (brand.status === 'suspended') {
    await signOut(auth);
    throw accessError(
      'auth/brand-suspended',
      'Esta marca está suspendida. No se pueden sumar empleados.'
    );
  }

  const { ensureDefaultBranch } = await import('./branches');
  const defaultBranch = await ensureDefaultBranch(brand.id);

  await setDoc(doc(db, 'users', user.uid), {
    email: (user.email ?? email).toLowerCase(),
    name: input.name.trim(),
    role: 'employee',
    brandId: brand.id,
    branchId: defaultBranch.id,
    inviteCode: brand.inviteCode,
    pendingApproval: true,
    active: false,
    createdAt: serverTimestamp(),
  });

  return { user, brandId: brand.id, brandName: brand.name };
}

export async function approvePendingUser(
  uid: string,
  actor: { userId: string; userName?: string },
  role: BrandRole = 'employee',
  branchId?: string | null
): Promise<void> {
  const payload: Record<string, unknown> = {
    pendingApproval: false,
    active: true,
    role,
  };
  if (branchId) payload.branchId = branchId;
  await updateDoc(doc(db, 'users', uid), payload);
  await logAudit({
    action: 'user_update',
    entityType: 'user',
    entityId: uid,
    summary: `Empleado aprobado (${role})`,
    userId: actor.userId,
    userName: actor.userName,
  });
}

export async function rejectPendingUser(
  uid: string,
  actor: { userId: string; userName?: string }
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), {
    pendingApproval: false,
    active: false,
  });
  await logAudit({
    action: 'user_update',
    entityType: 'user',
    entityId: uid,
    summary: 'Solicitud de empleado rechazada',
    userId: actor.userId,
    userName: actor.userName,
  });
}

/**
 * Si hay Auth pero falta el doc users/{uid}, y existe una marca con ownerUid,
 * recrea el perfil owner para poder entrar (estilo Tiendanube: ya podés usar).
 */
export async function repairOwnerProfileIfMissing(user: User): Promise<UserProfile | null> {
  const existing = await getUserProfile(user.uid);
  if (existing) return existing;

  const brand = await findBrandByOwnerUid(user.uid);
  if (!brand) return null;

  await setDoc(
    doc(db, 'users', user.uid),
    {
      email: (user.email ?? brand.email ?? '').toLowerCase(),
      name: user.displayName || brand.name || 'Dueño',
      role: 'owner',
      brandId: brand.id,
      active: true,
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );

  return getUserProfile(user.uid);
}

/** Crea un usuario de la marca sin reemplazar la sesión del admin. */
export async function createUserAsAdmin(
  email: string,
  password: string,
  name: string,
  role: BrandRole,
  actor: { userId: string; userName?: string; brandId?: string; branchId?: string | null }
): Promise<UserProfile> {
  const brandId = actor.brandId ?? requireBrandId();

  // Límite de plan
  const brand = await getBrand(brandId);
  if (brand) {
    const limits = getPlanLimits(brand.planId);
    const existing = await listUsers(brandId);
    if (existing.length >= limits.maxUsers) {
      throw accessError(
        'auth/not-authorized',
        `Tu plan (${brand.planId}) permite hasta ${limits.maxUsers} usuarios. Actualizá el plan.`
      );
    }
  }

  const { ensureDefaultBranch } = await import('./branches');
  const defaultBranch = await ensureDefaultBranch(brandId);
  const branchId = actor.branchId || defaultBranch.id;

  const appName = `Secondary-${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const result = await createUserWithEmailAndPassword(
      secondaryAuth,
      email.trim(),
      password
    );
    await createUserProfile(result.user, name.trim(), role, brandId, branchId);
    await logAudit({
      action: 'user_create',
      entityType: 'user',
      entityId: result.user.uid,
      summary: `Usuario creado: ${name} (${role})`,
      userId: actor.userId,
      userName: actor.userName,
    });
    const profile = await getUserProfile(result.user.uid);
    if (!profile) throw new Error('No se pudo crear el perfil');
    return profile;
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // ignore
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // ignore
    }
  }
}

export async function updateUserRole(
  uid: string,
  role: UserRole,
  actor: { userId: string; userName?: string }
): Promise<void> {
  await updateUser(uid, { role }, actor);
}

export async function updateUser(
  uid: string,
  data: {
    name?: string;
    role?: UserRole;
    active?: boolean;
    photoUrl?: string | null;
    branchId?: string | null;
  },
  actor: { userId: string; userName?: string }
): Promise<void> {
  const payload: Record<string, unknown> = {};
  if (data.name !== undefined) payload.name = data.name;
  if (data.role !== undefined) payload.role = data.role;
  if (data.active !== undefined) payload.active = data.active;
  if (data.photoUrl !== undefined) payload.photoUrl = data.photoUrl;
  if (data.branchId !== undefined) payload.branchId = data.branchId;
  await updateDoc(doc(db, 'users', uid), payload);
  const parts = [
    data.name ? `nombre: ${data.name}` : null,
    data.role ? `rol: ${data.role}` : null,
    data.active === false ? 'desactivado' : data.active === true ? 'activado' : null,
    data.photoUrl !== undefined ? 'foto' : null,
    data.branchId !== undefined ? 'sucursal' : null,
  ].filter(Boolean);
  await logAudit({
    action: 'user_update',
    entityType: 'user',
    entityId: uid,
    summary: `Usuario actualizado (${parts.join(', ')})`,
    userId: actor.userId,
    userName: actor.userName,
  });
}
