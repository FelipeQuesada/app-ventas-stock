import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { applyApprovedSubscriptionPayment } from './billing';
import { normalizePlanId } from './sharedPlans';

export type CheckoutLeadStatus = 'pending_payment' | 'converted' | 'abandoned';

export type CheckoutLead = {
  email: string;
  ownerName: string;
  brandName: string;
  planId: 'pro' | 'enterprise';
  phone?: string | null;
  cuit?: string | null;
  status: CheckoutLeadStatus;
  passwordEnc?: string | null;
  mpPreapprovalId?: string | null;
  brandId?: string | null;
  userId?: string | null;
  createdAt?: FirebaseFirestore.Timestamp;
  updatedAt?: FirebaseFirestore.Timestamp;
};

function leadCryptoKey(secret: string): Buffer {
  return createHash('sha256').update(`controlmas-checkout-lead:${secret}`).digest();
}

export function encryptLeadPassword(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', leadCryptoKey(secret), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

export function decryptLeadPassword(payload: string, secret: string): string {
  const buf = Buffer.from(payload, 'base64url');
  if (buf.length < 28) throw new Error('passwordEnc inválido');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const data = buf.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', leadCryptoKey(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function slugifyBrandName(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'marca'
  );
}

function randomInviteCode(): string {
  return randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
}

export function leadExternalReference(leadId: string, planId: string): string {
  return `lead_${leadId}|${planId}`;
}

export async function authEmailExists(email: string): Promise<boolean> {
  try {
    await getAuth().getUserByEmail(email);
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/user-not-found') return false;
    throw err;
  }
}

/**
 * Crea Auth + marca activa a partir de un lead (una sola vez).
 * Borra la contraseña cifrada del lead al convertir.
 */
export async function fulfillCheckoutLead(input: {
  leadId: string;
  cryptoSecret: string;
  mpPreapprovalId?: string;
  payment?: {
    amount: number;
    currency: string;
    mpPaymentId: string;
    paidAt?: Date;
    externalReference?: string;
  };
}): Promise<{ brandId: string; userId: string; created: boolean }> {
  const db = getFirestore();
  const leadRef = db.collection('checkoutLeads').doc(input.leadId);

  const leadSnap = await leadRef.get();
  if (!leadSnap.exists) {
    throw new Error(`Lead ${input.leadId} no existe`);
  }
  const lead = leadSnap.data() as CheckoutLead;

  if (lead.status === 'converted' && lead.brandId && lead.userId) {
    if (input.payment) {
      await applyApprovedSubscriptionPayment({
        brandId: lead.brandId,
        planId: lead.planId,
        amount: input.payment.amount,
        currency: input.payment.currency,
        mpPaymentId: input.payment.mpPaymentId,
        mpPreapprovalId: input.mpPreapprovalId || lead.mpPreapprovalId || undefined,
        externalReference: input.payment.externalReference,
        paidAt: input.payment.paidAt,
      });
    }
    return { brandId: lead.brandId, userId: lead.userId, created: false };
  }

  if (!lead.passwordEnc) {
    throw new Error(`Lead ${input.leadId} sin passwordEnc (ya usado o inválido)`);
  }

  const password = decryptLeadPassword(lead.passwordEnc, input.cryptoSecret);
  const email = String(lead.email || '').trim().toLowerCase();
  const ownerName = String(lead.ownerName || '').trim() || email.split('@')[0] || 'Dueño';
  const brandName = String(lead.brandName || '').trim() || 'Mi marca';
  const planId = normalizePlanId(lead.planId) as 'pro' | 'enterprise';

  let userId: string;
  try {
    const existing = await getAuth().getUserByEmail(email);
    userId = existing.uid;
  } catch {
    const created = await getAuth().createUser({
      email,
      password,
      displayName: ownerName,
      emailVerified: false,
    });
    userId = created.uid;
  }

  let slug = slugifyBrandName(brandName);
  const slugHit = await db.collection('brands').where('slug', '==', slug).limit(1).get();
  if (!slugHit.empty) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const brandRef = db.collection('brands').doc();
  const brandId = brandRef.id;
  const now = new Date();
  const periodEnd = new Date(now);
  periodEnd.setMonth(periodEnd.getMonth() + 1);

  await brandRef.set({
    name: brandName,
    slug,
    ownerUid: userId,
    planId,
    status: 'active',
    subscriptionStatus: 'active',
    trialStartedAt: null,
    trialEndsAt: null,
    planExpiresAt: Timestamp.fromDate(periodEnd),
    currentPeriodStart: Timestamp.fromDate(now),
    currentPeriodEnd: Timestamp.fromDate(periodEnd),
    billingExempt: false,
    customAccess: false,
    lastActivityAt: Timestamp.fromDate(now),
    inviteCode: randomInviteCode(),
    phone: lead.phone || null,
    email,
    cuit: lead.cuit || null,
    logoUrl: null,
    mpPreapprovalId: input.mpPreapprovalId || lead.mpPreapprovalId || null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await db.collection('users').doc(userId).set(
    {
      email,
      name: ownerName,
      role: 'owner',
      brandId,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await getAuth().setCustomUserClaims(userId, {
    brandId,
    role: 'owner',
    active: true,
  });

  // Sucursal default (best-effort)
  try {
    const branchRef = db.collection('branches').doc();
    await branchRef.set({
      brandId,
      name: 'Principal',
      isDefault: true,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await db.collection('users').doc(userId).set({ branchId: branchRef.id }, { merge: true });
  } catch (err) {
    logger.warn('No se pudo crear sucursal default del lead', { leadId: input.leadId, err });
  }

  await leadRef.set(
    {
      status: 'converted',
      brandId,
      userId,
      passwordEnc: FieldValue.delete(),
      convertedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      mpPreapprovalId: input.mpPreapprovalId || lead.mpPreapprovalId || null,
    },
    { merge: true }
  );

  if (input.payment) {
    await applyApprovedSubscriptionPayment({
      brandId,
      planId,
      amount: input.payment.amount,
      currency: input.payment.currency,
      mpPaymentId: input.payment.mpPaymentId,
      mpPreapprovalId: input.mpPreapprovalId || lead.mpPreapprovalId || undefined,
      externalReference: input.payment.externalReference,
      paidAt: input.payment.paidAt,
    });
  }

  logger.info('Checkout lead convertido', { leadId: input.leadId, brandId, userId, planId });
  return { brandId, userId, created: true };
}
