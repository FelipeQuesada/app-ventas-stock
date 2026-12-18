/**
 * Migración DRY-RUN / APPLY: comercios en plan gratuito → prueba 3 meses.
 *
 * NO ejecuta nada en producción sin --apply y sin GOOGLE_APPLICATION_CREDENTIALS.
 *
 * Uso:
 *   node scripts/migrate-trial-policy.mjs            # dry-run
 *   node scripts/migrate-trial-policy.mjs --apply    # escribe (requiere auth admin)
 *
 * Política:
 * - Marcas con billingExempt/customAccess o advance-coat: no se tocan (acceso personalizado).
 * - Marcas starter/trial activas sin período pago: trialStartedAt=ahora, trialEndsAt=+3 meses.
 * - Marcas pro/enterprise active existentes: se marcan billingExempt para respetar acuerdo previo
 *   (salvo que ya tengan mpPreapprovalId / currentPeriodEnd).
 */

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';

const APPLY = process.argv.includes('--apply');

function addCalendarMonths(from, months) {
  const year = from.getFullYear();
  const month = from.getMonth();
  const day = from.getDate();
  const target = new Date(year, month + months, 1, 12, 0, 0, 0);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target;
}

initializeApp({ credential: applicationDefault() });
const db = getFirestore();

const snap = await db.collection('brands').get();
const now = new Date();
const trialEnd = addCalendarMonths(now, 3);
let planned = 0;

for (const doc of snap.docs) {
  const data = doc.data() || {};
  const id = doc.id;
  if (id === 'advance-coat' || data.billingExempt === true || data.customAccess === true) {
    console.log(`[skip personalizado] ${id} ${data.name || ''}`);
    continue;
  }

  const planId = data.planId === 'trial' ? 'starter' : data.planId || 'starter';
  const hasPaid =
    data.mpPreapprovalId ||
    data.currentPeriodEnd ||
    (planId === 'pro' || planId === 'enterprise') && data.status === 'active';

  if (hasPaid && (planId === 'pro' || planId === 'enterprise')) {
    const patch = {
      billingExempt: true,
      customAccess: true,
      updatedAt: FieldValue.serverTimestamp(),
    };
    console.log(`[personalizar pago previo] ${id} ${data.name || ''}`, patch);
    planned += 1;
    if (APPLY) await doc.ref.set(patch, { merge: true });
    continue;
  }

  if (planId === 'starter' || planId === 'trial' || data.status === 'trial' || data.status === 'active') {
    const patch = {
      planId: 'starter',
      status: 'trial',
      subscriptionStatus: 'trialing',
      trialStartedAt: Timestamp.fromDate(now),
      trialEndsAt: Timestamp.fromDate(trialEnd),
      planExpiresAt: Timestamp.fromDate(trialEnd),
      billingExempt: false,
      customAccess: false,
      updatedAt: FieldValue.serverTimestamp(),
    };
    console.log(`[trial 3 meses] ${id} ${data.name || ''}`, {
      trialEndsAt: trialEnd.toISOString(),
    });
    planned += 1;
    if (APPLY) await doc.ref.set(patch, { merge: true });
  }
}

console.log(
  APPLY
    ? `Aplicado. Cambios: ${planned}`
    : `Dry-run listo. Cambios planeados: ${planned}. Corré con --apply para escribir.`
);
