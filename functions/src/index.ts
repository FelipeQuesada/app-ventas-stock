import { timingSafeEqual } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onRequest } from 'firebase-functions/v2/https';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { buildCajaCierreText, buildCajaRetiroText } from './cajaMessages';
import { autoCloseMissingCajas } from './autoCloseCaja';
import { buildSaleGroupTextFromDoc } from './saleGroupText';
import { sendTelegramMessage } from './telegram';
import {
  ensurePlansConfigDoc,
  loadPlansConfig,
  priceForPlan,
  applyApprovedSubscriptionPayment,
  markBrandReadOnlyIfExpired,
  toDate,
  buildTrialFields,
} from './billing';
import {
  amountsMatch,
  createMpTestUser,
  createPendingPreapproval,
  getPayment,
  getPreapproval,
  isMpTestPayerEmail,
  isPayerCollectorMismatch,
  isSandboxToken,
  mercadopagoUserMessage,
  parseExternalReference,
  updatePreapprovalStatus,
} from './mercadopago';
import {
  authEmailExists,
  encryptLeadPassword,
  fulfillCheckoutLead,
  leadExternalReference,
  slugifyBrandName,
} from './checkoutLeads';
import { normalizePlanId, planDisplayName } from './sharedPlans';

initializeApp();

const ADVANCE_BRAND_ID = 'advance-coat';

type UserClaimsPayload = {
  brandId: string | null;
  role: string;
  active: boolean;
};

async function syncUserClaims(
  uid: string,
  data: FirebaseFirestore.DocumentData | undefined
): Promise<UserClaimsPayload> {
  const role = String(data?.role || 'employee');
  const pending = data?.pendingApproval === true;
  const active = !pending && data?.active !== false;
  let brandId: string | null =
    typeof data?.brandId === 'string' && data.brandId.trim().length > 0
      ? data.brandId.trim()
      : null;
  if (role === 'super_admin') {
    brandId = null;
  } else if (!brandId) {
    brandId = ADVANCE_BRAND_ID;
  }
  const claims: UserClaimsPayload = { brandId, role, active };
  await getAuth().setCustomUserClaims(uid, claims);
  return claims;
}

const LEGACY_COLLECTIONS = [
  'products',
  'sales',
  'saleDrafts',
  'caja',
  'cajaCentral',
  'cajaCentralMovements',
  'customers',
  'presupuestos',
  'flexShipments',
  'auditLogs',
] as const;

function needsLegacyBrandId(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function isAdvanceBrandName(name: unknown): boolean {
  const n = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return n === 'advance coat' || n === 'advancecoat' || n.includes('advance coat');
}

type SealResult = {
  ok: true;
  summary: Record<string, number>;
  brandIdSamples: Record<string, Record<string, number>>;
  brands: Array<{ id: string; name: string }>;
  advanceMembers: Array<{
    email: string;
    role: string;
    active: unknown;
    pendingApproval: unknown;
    brandId: unknown;
  }>;
  dominantProductBrandId: string | null;
  force: boolean;
};

/**
 * Sella brandId advance-coat (Admin SDK) para que empleados puedan listar.
 * force=true: mueve a advance-coat todo lo que no sea de otra marca real distinta.
 */
async function runSealAdvanceLegacyBrandIds(force = false): Promise<SealResult> {
  const db = getFirestore();
  const brandDocs = await db.collection('brands').get();
  const brands = brandDocs.docs.map((d) => ({
    id: d.id,
    name: String(d.data().name || ''),
  }));
  const brandIds = new Set(brands.map((b) => b.id));
  const otherRealBrandIds = new Set(
    brands
      .filter((b) => b.id !== ADVANCE_BRAND_ID && !isAdvanceBrandName(b.name))
      .map((b) => b.id)
  );
  // Marcas duplicadas "Advance Coat" con otro id → también unificar a advance-coat
  const duplicateAdvanceBrandIds = new Set(
    brands
      .filter((b) => b.id !== ADVANCE_BRAND_ID && isAdvanceBrandName(b.name))
      .map((b) => b.id)
  );

  const summary: Record<string, number> = {};
  const brandIdSamples: Record<string, Record<string, number>> = {};
  let dominantProductBrandId: string | null = null;

  for (const col of LEGACY_COLLECTIONS) {
    const snap = await db.collection(col).get();
    let batch = db.batch();
    let ops = 0;
    let updated = 0;
    const counts: Record<string, number> = {};

    for (const docSnap of snap.docs) {
      const raw = docSnap.data().brandId;
      const key =
        raw === undefined || raw === null || raw === ''
          ? '(vacío)'
          : String(raw);
      counts[key] = (counts[key] || 0) + 1;

      const missing = needsLegacyBrandId(raw);
      const asString = typeof raw === 'string' ? raw : '';
      const orphan =
        typeof raw === 'string' &&
        raw.length > 0 &&
        raw !== ADVANCE_BRAND_ID &&
        !brandIds.has(raw);
      const duplicateAdvance =
        typeof raw === 'string' && duplicateAdvanceBrandIds.has(raw);
      const notAdvanceString =
        force &&
        (missing ||
          typeof raw !== 'string' ||
          raw !== ADVANCE_BRAND_ID) &&
        !(typeof raw === 'string' && otherRealBrandIds.has(raw));

      // Sellar: vacío, huérfano, duplicado Advance, o force (salvo otras marcas reales)
      if (!(missing || orphan || duplicateAdvance || notAdvanceString)) continue;
      if (asString === ADVANCE_BRAND_ID) continue;

      batch.update(docSnap.ref, {
        brandId: ADVANCE_BRAND_ID,
        updatedAt: FieldValue.serverTimestamp(),
      });
      ops += 1;
      updated += 1;
      if (ops >= 400) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }
    if (ops > 0) await batch.commit();
    summary[col] = updated;
    brandIdSamples[col] = counts;

    if (col === 'products') {
      let best = 0;
      for (const [k, v] of Object.entries(counts)) {
        if (v > best) {
          best = v;
          dominantProductBrandId = k === '(vacío)' ? null : k;
        }
      }
    }
  }

  const usersSnap = await db.collection('users').get();
  let batch = db.batch();
  let ops = 0;
  let usersUpdated = 0;
  let usersReactivated = 0;
  const advanceMembers: SealResult['advanceMembers'] = [];

  for (const docSnap of usersSnap.docs) {
    const data = docSnap.data();
    if (data.role === 'super_admin') continue;

    const email = String(data.email || '').toLowerCase();
    const current = data.brandId as string | null | undefined;
    const missing = needsLegacyBrandId(current);
    const orphan =
      typeof current === 'string' &&
      current.length > 0 &&
      current !== ADVANCE_BRAND_ID &&
      !brandIds.has(current);
    const onDuplicateAdvance =
      typeof current === 'string' && duplicateAdvanceBrandIds.has(current);
    const emailLooksAdvance = email.includes('advance');
    const isAdvance =
      missing ||
      orphan ||
      onDuplicateAdvance ||
      current === ADVANCE_BRAND_ID ||
      emailLooksAdvance ||
      (force && !(typeof current === 'string' && otherRealBrandIds.has(current)));

    const patch: Record<string, unknown> = {};
    if (
      missing ||
      orphan ||
      onDuplicateAdvance ||
      emailLooksAdvance ||
      (force && isAdvance && current !== ADVANCE_BRAND_ID)
    ) {
      if (!(typeof current === 'string' && otherRealBrandIds.has(current) && !emailLooksAdvance && !onDuplicateAdvance)) {
        patch.brandId = ADVANCE_BRAND_ID;
      }
    }

    if (
      (isAdvance || patch.brandId === ADVANCE_BRAND_ID) &&
      data.pendingApproval !== true &&
      data.active === false
    ) {
      patch.active = true;
      patch.pendingApproval = false;
      usersReactivated += 1;
    }

    // Aprobados de Advance: asegurar active true
    if (
      (patch.brandId === ADVANCE_BRAND_ID || current === ADVANCE_BRAND_ID || onDuplicateAdvance) &&
      data.pendingApproval !== true &&
      data.active !== true
    ) {
      patch.active = true;
      if (data.active === false) usersReactivated += 1;
    }

    if (Object.keys(patch).length > 0) {
      batch.update(docSnap.ref, patch);
      ops += 1;
      usersUpdated += 1;
      if (ops >= 400) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }

    const finalBrand = (patch.brandId as string | undefined) ?? current ?? null;
    if (
      finalBrand === ADVANCE_BRAND_ID ||
      isAdvance ||
      emailLooksAdvance ||
      onDuplicateAdvance
    ) {
      advanceMembers.push({
        email: String(data.email || ''),
        role: String(data.role || ''),
        active: patch.active ?? data.active,
        pendingApproval: data.pendingApproval,
        brandId: finalBrand,
      });
    }
  }
  if (ops > 0) await batch.commit();
  summary.users = usersUpdated;
  summary.usersReactivated = usersReactivated;

  // Asegurar doc brands/advance-coat
  const advanceRef = db.collection('brands').doc(ADVANCE_BRAND_ID);
  const advanceSnap = await advanceRef.get();
  if (!advanceSnap.exists) {
    await advanceRef.set({
      name: 'Advance Coat',
      planId: 'enterprise',
      status: 'active',
      billingExempt: true,
      customAccess: true,
      subscriptionStatus: 'active',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    summary.brandsCreated = 1;
  } else {
    const cur = advanceSnap.data() || {};
    if (cur.billingExempt !== true) {
      await advanceRef.set(
        {
          billingExempt: true,
          customAccess: true,
          planId: cur.planId || 'enterprise',
          status: cur.status || 'active',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
  }

  // Custom claims: necesario para que las queries list pasen las rules
  // Releer users después de los patches de brandId/active
  const usersFresh = await db.collection('users').get();
  let claimsSynced = 0;
  for (const docSnap of usersFresh.docs) {
    try {
      await syncUserClaims(docSnap.id, docSnap.data());
      claimsSynced += 1;
    } catch (err) {
      logger.warn('No se pudo sync claims', { uid: docSnap.id, err });
    }
  }
  summary.claimsSynced = claimsSynced;

  logger.info('sealAdvanceLegacyBrandIds ok', {
    summary,
    brandIdSamples,
    dominantProductBrandId,
    force,
  });

  return {
    ok: true,
    summary,
    brandIdSamples,
    brands,
    advanceMembers: advanceMembers.slice(0, 50),
    dominantProductBrandId,
    force,
  };
}

/** Mantiene custom claims brandId/role/active al crear/editar users/{uid}. */
export const syncUserClaimsOnWrite = onDocumentWritten(
  { document: 'users/{userId}', region: 'southamerica-east1' },
  async (event) => {
    const uid = event.params.userId;
    const after = event.data?.after;
    if (!after?.exists) return;
    try {
      await syncUserClaims(uid, after.data());
    } catch (err) {
      logger.error('syncUserClaimsOnWrite failed', { uid, err });
    }
  }
);

/** El cliente llama esto tras login para sellar claims y forzar token fresco. */
export const refreshMyClaims = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Tenés que iniciar sesión.');
    }
    const snap = await getFirestore().collection('users').doc(uid).get();
    if (!snap.exists) {
      throw new HttpsError('not-found', 'No hay perfil de usuario.');
    }
    const claims = await syncUserClaims(uid, snap.data());
    return { ok: true, claims };
  }
);


/**
 * Sella brandId advance-coat en docs legacy (Admin SDK).
 * Solo super_admin / felimq09. Pasar { force: true } para unificar duplicados.
 */
export const sealAdvanceLegacyBrandIds = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const email = (request.auth?.token?.email as string | undefined)?.toLowerCase() ?? '';
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Tenés que iniciar sesión.');
    }

    const db = getFirestore();
    const profile = (await db.collection('users').doc(uid).get()).data();
    const isSuper =
      email === 'felimq09@gmail.com' ||
      profile?.role === 'super_admin' ||
      (typeof profile?.email === 'string' && profile.email.toLowerCase() === 'felimq09@gmail.com');
    if (!isSuper) {
      throw new HttpsError('permission-denied', 'Solo super admin puede migrar Advance.');
    }

    const force = Boolean((request.data as { force?: boolean } | undefined)?.force);
    return runSealAdvanceLegacyBrandIds(force);
  }
);

/** Token de BotFather — firebase functions:secrets:set TELEGRAM_BOT_TOKEN */
const telegramBotToken = defineSecret('TELEGRAM_BOT_TOKEN');
/** ID del grupo/chat — firebase functions:secrets:set TELEGRAM_CHAT_ID */
const telegramChatId = defineSecret('TELEGRAM_CHAT_ID');
/**
 * JSON de config web del cliente (apiKey, authDomain, projectId, …).
 * firebase functions:secrets:set WEB_CLIENT_FIREBASE_CONFIG
 * (no puede empezar con FIREBASE_ — prefijo reservado)
 */
const firebaseWebConfig = defineSecret('WEB_CLIENT_FIREBASE_CONFIG');

const functionOpts = {
  region: 'southamerica-east1' as const,
  secrets: [telegramBotToken, telegramChatId],
};

/** Expone la config pública del cliente sin versionarla en el repo ni en Vercel VITE_*. */
export const getWebFirebaseConfig = onRequest(
  {
    region: 'southamerica-east1',
    secrets: [firebaseWebConfig],
    cors: true,
  },
  (req, res) => {
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      const parsed = JSON.parse(firebaseWebConfig.value()) as Record<string, unknown>;
      if (!parsed.apiKey || !parsed.projectId || !parsed.authDomain) {
        throw new Error('WEB_CLIENT_FIREBASE_CONFIG incompleto');
      }
      res.set('Cache-Control', 'public, max-age=300');
      res.status(200).json(parsed);
    } catch (err) {
      logger.error('getWebFirebaseConfig falló', err);
      res.status(500).json({ error: 'Config no disponible' });
    }
  }
);

function argentinaDateId(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Resuelve a qué chat mandar:
 * - Advance (o docs sin brandId): secret global TELEGRAM_CHAT_ID
 * - Otras marcas: solo si brands/{id}.telegramEnabled !== false y telegramChatId
 */
async function resolveTelegramChatId(brandId: unknown): Promise<string | null> {
  const bid =
    typeof brandId === 'string' && brandId.trim().length > 0 ? brandId.trim() : ADVANCE_BRAND_ID;

  try {
    const snap = await getFirestore().collection('brands').doc(bid).get();
    const data = snap.exists ? snap.data() ?? {} : {};

    if (snap.exists && data.telegramEnabled === false) {
      logger.info('Telegram deshabilitado para la marca', { brandId: bid });
      return null;
    }

    // Advance (o legacy): bot + chat global de Control+
    if (bid === ADVANCE_BRAND_ID) {
      const globalId = telegramChatId.value()?.trim();
      return globalId || null;
    }

    if (!snap.exists) {
      logger.info('Telegram: marca inexistente, se omite', { brandId: bid });
      return null;
    }

    const chat =
      typeof data.telegramChatId === 'string' ? data.telegramChatId.trim() : '';
    if (!chat) {
      logger.info('Telegram sin chatId configurado', { brandId: bid });
      return null;
    }
    return chat;
  } catch (err) {
    logger.error('Telegram: error leyendo marca', { brandId: bid, err });
    return null;
  }
}

async function notifyTelegramForBrand(brandId: unknown, text: string): Promise<boolean> {
  const chatId = await resolveTelegramChatId(brandId);
  if (!chatId) return false;
  await sendTelegramMessage(telegramBotToken.value(), chatId, text);
  return true;
}

export const onSaleCreatedNotifyTelegram = onDocumentCreated(
  {
    ...functionOpts,
    document: 'sales/{saleId}',
  },
  async (event) => {
    const snap = event.data;
    if (!snap) {
      logger.warn('onSaleCreatedNotifyTelegram: sin snapshot');
      return;
    }

    const data = snap.data();
    if (data.recordType === 'presupuesto') {
      logger.info('Omitiendo presupuesto', { saleId: event.params.saleId });
      return;
    }

    const sent = await notifyTelegramForBrand(
      data.brandId,
      buildSaleGroupTextFromDoc(data)
    );
    if (!sent) {
      logger.info('Venta sin destino Telegram', {
        saleId: event.params.saleId,
        brandId: data.brandId ?? null,
      });
      return;
    }
    logger.info('Venta notificada a Telegram', { saleId: event.params.saleId });
  }
);

/**
 * Cierre de caja y retiros.
 * Dispara si cambia telegramEventId, o si es un cierre (entryType === 'cierre' o legacy
 * sin entryType) con cambios de totales — cubre clientes viejos sin telegramEventId.
 * No avisa al solo actualizar el fondo de cambio (entryType === 'fondo').
 */
export const onCajaWrittenNotifyTelegram = onDocumentWritten(
  {
    ...functionOpts,
    document: 'caja/{cajaId}',
  },
  async (event) => {
    const cajaId = event.params.cajaId;
    if (cajaId === '_central') return;

    const after = event.data?.after;
    if (!after?.exists) return;

    const data = after.data();
    if (!data) return;

    const before = event.data?.before;
    const beforeData = before?.exists ? before.data() : undefined;

    const eventId = typeof data.telegramEventId === 'string' ? data.telegramEventId : '';
    const prevEventId =
      beforeData && typeof beforeData.telegramEventId === 'string'
        ? beforeData.telegramEventId
        : '';

    const isRetiro = data.entryType === 'retiro' || cajaId.startsWith('retiro-');
    const isFondo = data.entryType === 'fondo';
    if (isFondo) {
      logger.info('Caja fondo sin notificación Telegram', { cajaId });
      return;
    }

    let shouldNotify = false;

    if (eventId && eventId !== prevEventId) {
      shouldNotify = true;
    } else if (!isRetiro && (data.entryType === 'cierre' || data.entryType == null)) {
      // Fallback: cierre real (o legacy sin entryType) sin telegramEventId nuevo
      const fp = [
        data.cajaTotal,
        data.totalGuardado,
        data.closedByName,
        data.sinMovimiento === true,
      ].join('|');
      const prevFp = beforeData
        ? [
            beforeData.cajaTotal,
            beforeData.totalGuardado,
            beforeData.closedByName,
            beforeData.sinMovimiento === true,
          ].join('|')
        : '';
      shouldNotify =
        fp !== prevFp && typeof data.closedByName === 'string' && data.closedByName.length > 0;
    }

    if (!shouldNotify) {
      logger.info('Caja write sin notificación Telegram', {
        cajaId,
        entryType: data.entryType ?? null,
        hasEventId: Boolean(eventId),
      });
      return;
    }

    const text = isRetiro ? buildCajaRetiroText(data) : buildCajaCierreText(data);

    const sent = await notifyTelegramForBrand(data.brandId, text);
    if (!sent) {
      logger.info('Caja sin destino Telegram', {
        cajaId,
        brandId: data.brandId ?? null,
        entryType: isRetiro ? 'retiro' : 'cierre',
      });
      return;
    }
    logger.info('Caja notificada a Telegram', {
      cajaId,
      brandId: data.brandId ?? null,
      entryType: isRetiro ? 'retiro' : 'cierre',
      eventId: eventId || 'fallback-cierre',
    });
  }
);

/** 21:00 Argentina, lunes a viernes — avisa si el día aún no tiene cierre real. */
export const remindMissingCajaCierreTelegram = onSchedule(
  {
    schedule: '0 21 * * 1-5',
    timeZone: 'America/Argentina/Buenos_Aires',
    region: 'southamerica-east1',
    secrets: [telegramBotToken, telegramChatId],
  },
  async () => {
    const dayId = argentinaDateId();
    const snap = await getFirestore().collection('caja').doc(dayId).get();
    const data = snap.exists ? snap.data() : undefined;
    const hasCierre = !!data && data.entryType === 'cierre';

    if (hasCierre) {
      logger.info('Cierre ya registrado; sin recordatorio', { dayId });
      return;
    }

    const text = [
      '*Recordatorio de caja*',
      `Hoy (${dayId}) todavía no hay cierre registrado en la app.`,
      '',
      'Si cerraron a mano, cargalo en Historial de caja → Día faltante.',
    ].join('\n');

    const sent = await notifyTelegramForBrand(ADVANCE_BRAND_ID, text);
    if (!sent) {
      logger.warn('Recordatorio de caja sin destino Telegram', { dayId });
      return;
    }
    logger.info('Recordatorio de caja enviado', { dayId });
  }
);

/** 23:59 Argentina — cierra la caja si nadie lo hizo, sumando el efectivo del día. */
export const autoCloseCajaDaily = onSchedule(
  {
    schedule: '59 23 * * *',
    timeZone: 'America/Argentina/Buenos_Aires',
    region: 'southamerica-east1',
    timeoutSeconds: 540,
  },
  async () => {
    await autoCloseMissingCajas();
  }
);

// ─── Billing / Mercado Pago / Trial ─────────────────────────────────────────

const mpAccessToken = defineSecret('MP_ACCESS_TOKEN');

const PUBLIC_WEB_URL =
  process.env.CONTROL_PLUS_WEB_URL || 'https://controlmas.com.ar';

function requireAuthUid(request: { auth?: { uid?: string } }): string {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Tenés que iniciar sesión.');
  return uid;
}

async function requireSuperAdmin(uid: string, email?: string): Promise<void> {
  const profile = (await getFirestore().collection('users').doc(uid).get()).data();
  const mail = (email || profile?.email || '').toString().toLowerCase();
  const isSuper =
    mail === 'felimq09@gmail.com' ||
    profile?.role === 'super_admin' ||
    (typeof profile?.email === 'string' && profile.email.toLowerCase() === 'felimq09@gmail.com');
  if (!isSuper) {
    throw new HttpsError('permission-denied', 'Solo administración general.');
  }
}

const ROOT_SUPER_ADMIN_EMAIL = 'felimq09@gmail.com';
const PRICE_CHANGE_PIN = '3132';
const PRICE_PIN_MAX_FAILURES = 8;
const PRICE_PIN_WINDOW_MS = 15 * 60 * 1000;

function pinsMatch(input: unknown): boolean {
  const given = Buffer.from(String(input ?? '').trim());
  const expected = Buffer.from(PRICE_CHANGE_PIN);
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}

async function assertPriceChangePin(uid: string, pin: unknown): Promise<void> {
  const ref = getFirestore().collection('platformSecrets').doc('pricePinGuard');
  const now = Date.now();
  const snap = await ref.get();
  const attempts = (snap.data()?.attempts || {}) as Record<
    string,
    { count?: number; windowStart?: number }
  >;
  const current = attempts[uid] || {};
  const windowStart = Number(current.windowStart || 0);
  const count = Number(current.count || 0);
  const inWindow = windowStart > 0 && now - windowStart < PRICE_PIN_WINDOW_MS;
  if (inWindow && count >= PRICE_PIN_MAX_FAILURES) {
    throw new HttpsError(
      'resource-exhausted',
      'Demasiados intentos. Esperá unos minutos y volvé a probar.'
    );
  }

  if (pinsMatch(pin)) {
    if (attempts[uid]) {
      delete attempts[uid];
      await ref.set({ attempts, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    return;
  }

  attempts[uid] = {
    count: inWindow ? count + 1 : 1,
    windowStart: inWindow ? windowStart : now,
  };
  await ref.set({ attempts, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  throw new HttpsError('permission-denied', 'Clave incorrecta.');
}

async function requireRootSuperAdmin(uid: string, email?: string): Promise<void> {
  await requireSuperAdmin(uid, email);
  const profile = (await getFirestore().collection('users').doc(uid).get()).data();
  const mail = (email || profile?.email || '').toString().toLowerCase();
  if (mail !== ROOT_SUPER_ADMIN_EMAIL) {
    throw new HttpsError(
      'permission-denied',
      'Solo la cuenta principal puede agregar o quitar super admins.'
    );
  }
}

async function assertBrandOwnerOrSuper(uid: string, brandId: string): Promise<{
  brand: Record<string, unknown>;
  isSuper: boolean;
}> {
  const db = getFirestore();
  const [userSnap, brandSnap] = await Promise.all([
    db.collection('users').doc(uid).get(),
    db.collection('brands').doc(brandId).get(),
  ]);
  if (!brandSnap.exists) throw new HttpsError('not-found', 'Comercio no encontrado.');
  const profile = userSnap.data();
  const email = (profile?.email || '').toString().toLowerCase();
  const isSuper =
    email === 'felimq09@gmail.com' || profile?.role === 'super_admin';
  const brand = brandSnap.data() || {};
  if (!isSuper && brand.ownerUid !== uid && profile?.brandId !== brandId) {
    throw new HttpsError('permission-denied', 'No podés gestionar este comercio.');
  }
  if (!isSuper && brand.ownerUid !== uid && profile?.role !== 'owner' && profile?.role !== 'admin') {
    throw new HttpsError('permission-denied', 'Solo el dueño o un admin puede contratar.');
  }
  return { brand, isSuper };
}

/** Precios públicos (validados en servidor). */
export const getPublicPlansConfig = onCall(
  { region: 'southamerica-east1' },
  async () => {
    const cfg = await ensurePlansConfigDoc();
    return {
      currency: cfg.currency,
      prices: cfg.prices,
      trialMonths: 3,
    };
  }
);

/** Superadmin: confirma la clave para ver el cambio de precios. */
export const verifyPlatformPricePin = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    await requireSuperAdmin(uid, request.auth?.token?.email as string | undefined);
    const data = (request.data || {}) as { pin?: string };
    await assertPriceChangePin(uid, data.pin);
    return { ok: true };
  }
);

/** Superadmin: actualizar precios en Firestore (fuente de verdad del cobro). */
export const updatePlatformPlanPrices = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    await requireSuperAdmin(uid, request.auth?.token?.email as string | undefined);
    const data = (request.data || {}) as { pro?: number; enterprise?: number; pin?: string };
    await assertPriceChangePin(uid, data.pin);
    const pro = Number(data.pro);
    const enterprise = Number(data.enterprise);
    if (!Number.isFinite(pro) || pro < 1 || !Number.isFinite(enterprise) || enterprise < 1) {
      throw new HttpsError('invalid-argument', 'Precios inválidos.');
    }
    await getFirestore().doc('platformConfig/plans').set(
      {
        currency: 'ARS',
        prices: { pro, enterprise },
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: uid,
      },
      { merge: true }
    );
    return { ok: true, prices: { pro, enterprise } };
  }
);

/** Superadmin: lista de cuentas con acceso a la plataforma. */
export const listPlatformSuperAdmins = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    await requireSuperAdmin(uid, request.auth?.token?.email as string | undefined);
    const db = getFirestore();
    const snap = await db.collection('users').where('role', '==', 'super_admin').get();
    const byId = new Map<string, Record<string, unknown>>();
    for (const docSnap of snap.docs) {
      byId.set(docSnap.id, { uid: docSnap.id, ...docSnap.data() });
    }
    const rootSnap = await db
      .collection('users')
      .where('email', '==', ROOT_SUPER_ADMIN_EMAIL)
      .limit(1)
      .get();
    for (const docSnap of rootSnap.docs) {
      byId.set(docSnap.id, { uid: docSnap.id, ...docSnap.data() });
    }
    const admins = [...byId.values()]
      .map((row) => ({
        uid: String(row.uid || ''),
        name: String(row.name || 'Super admin'),
        email: String(row.email || '').toLowerCase(),
        active: row.active !== false,
      }))
      .sort((a, b) => a.email.localeCompare(b.email, 'es'));
    return { admins };
  }
);

/** Cuenta principal: crea una cuenta nueva de super admin, sin marca. */
export const promotePlatformSuperAdmin = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    await requireRootSuperAdmin(uid, request.auth?.token?.email as string | undefined);
    const dataIn = (request.data || {}) as { email?: string; password?: string; name?: string };
    const email = String(dataIn.email || '')
      .trim()
      .toLowerCase();
    const password = String(dataIn.password || '');
    const name = String(dataIn.name || '').trim() || 'Super admin';
    if (!email.includes('@')) {
      throw new HttpsError('invalid-argument', 'Ingresá un email válido.');
    }
    if (password.length < 6) {
      throw new HttpsError('invalid-argument', 'La contraseña debe tener al menos 6 caracteres.');
    }
    if (email === ROOT_SUPER_ADMIN_EMAIL) {
      throw new HttpsError('already-exists', 'Esa cuenta ya es super admin.');
    }
    if (await authEmailExists(email)) {
      throw new HttpsError('already-exists', 'Ese email ya tiene una cuenta. Usá otro mail.');
    }

    const created = await getAuth().createUser({
      email,
      password,
      displayName: name,
      emailVerified: true,
    });
    const profile = {
      email,
      name,
      role: 'super_admin',
      brandId: null,
      branchId: null,
      active: true,
      pendingApproval: false,
      createdAsSuperAdmin: true,
      createdAt: FieldValue.serverTimestamp(),
      promotedAt: FieldValue.serverTimestamp(),
      promotedBy: uid,
    };
    try {
      await getFirestore().collection('users').doc(created.uid).set(profile);
      await syncUserClaims(created.uid, profile);
    } catch (err) {
      await getAuth().deleteUser(created.uid).catch(() => undefined);
      throw err;
    }
    return { ok: true, uid: created.uid, email };
  }
);

/** Cuenta principal: saca el acceso de super admin y restaura el rol anterior. */
export const demotePlatformSuperAdmin = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    await requireRootSuperAdmin(uid, request.auth?.token?.email as string | undefined);
    const targetUid = String((request.data as { uid?: string } | undefined)?.uid || '').trim();
    if (!targetUid) {
      throw new HttpsError('invalid-argument', 'Falta el usuario.');
    }
    if (targetUid === uid) {
      throw new HttpsError('failed-precondition', 'No podés quitarte el acceso a vos mismo.');
    }
    const db = getFirestore();
    const ref = db.collection('users').doc(targetUid);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Usuario no encontrado.');
    const data = snap.data() || {};
    const email = String(data.email || '').toLowerCase();
    if (email === ROOT_SUPER_ADMIN_EMAIL) {
      throw new HttpsError('failed-precondition', 'La cuenta principal no se puede quitar.');
    }
    if (data.role !== 'super_admin') {
      throw new HttpsError('failed-precondition', 'Esa cuenta no es super admin.');
    }
    if (data.createdAsSuperAdmin === true) {
      await getAuth().deleteUser(targetUid);
      await ref.delete();
      return { ok: true };
    }
    const restoredRole = String(data.previousRole || 'employee');
    const restoredBrandId =
      typeof data.previousBrandId === 'string' && data.previousBrandId.trim()
        ? data.previousBrandId.trim()
        : ADVANCE_BRAND_ID;
    const restoredBranchId =
      typeof data.previousBranchId === 'string' && data.previousBranchId.trim()
        ? data.previousBranchId.trim()
        : null;
    await ref.set(
      {
        role: restoredRole === 'super_admin' ? 'employee' : restoredRole,
        brandId: restoredBrandId,
        branchId: restoredBranchId,
        previousRole: FieldValue.delete(),
        previousBrandId: FieldValue.delete(),
        previousBranchId: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    await syncUserClaims(targetUid, {
      ...data,
      role: restoredRole === 'super_admin' ? 'employee' : restoredRole,
      brandId: restoredBrandId,
      active: data.active !== false,
    });
    return { ok: true };
  }
);

/**
 * Checkout público Pro/Empresa SIN crear cuenta Auth todavía.
 * Guarda un lead (remarketing) + abre Mercado Pago. La cuenta se crea al confirmar el pago.
 */
export const startPaidCheckoutLead = onCall(
  {
    region: 'southamerica-east1',
    secrets: [mpAccessToken],
  },
  async (request) => {
    const data = (request.data || {}) as {
      email?: string;
      password?: string;
      ownerName?: string;
      brandName?: string;
      planId?: string;
      phone?: string;
      cuit?: string;
    };

    const email = String(data.email || '')
      .trim()
      .toLowerCase();
    const password = String(data.password || '');
    const ownerName = String(data.ownerName || '').trim();
    const brandName = String(data.brandName || '').trim();
    const planId = normalizePlanId(String(data.planId || ''));
    const phone = String(data.phone || '').trim() || null;
    const cuit = String(data.cuit || '').replace(/\D/g, '') || null;

    if (!email.includes('@')) {
      throw new HttpsError('invalid-argument', 'Ingresá un email válido.');
    }
    if (password.length < 6) {
      throw new HttpsError('invalid-argument', 'La contraseña debe tener al menos 6 caracteres.');
    }
    if (ownerName.length < 2) {
      throw new HttpsError('invalid-argument', 'Ingresá tu nombre.');
    }
    if (brandName.length < 2) {
      throw new HttpsError('invalid-argument', 'Ingresá el nombre de tu marca.');
    }
    if (planId !== 'pro' && planId !== 'enterprise') {
      throw new HttpsError('invalid-argument', 'Solo se pueden contratar Pro o Empresa.');
    }

    if (await authEmailExists(email)) {
      throw new HttpsError(
        'already-exists',
        'Ese email ya tiene cuenta en Control+. Iniciá sesión o recuperá la contraseña.'
      );
    }

    const token = mpAccessToken.value();
    if (!token) {
      throw new HttpsError(
        'failed-precondition',
        'Mercado Pago no está configurado todavía (falta MP_ACCESS_TOKEN).'
      );
    }

    const cfg = await ensurePlansConfigDoc();
    const amount = priceForPlan(cfg, planId);
    if (amount == null || amount <= 0) {
      throw new HttpsError('failed-precondition', 'Precio no configurado para este plan.');
    }

    const db = getFirestore();
    // Reutilizar lead no convertido del mismo email (remarketing / reintento)
    const existing = await db.collection('checkoutLeads').where('email', '==', email).limit(8).get();
    const reusable = existing.docs.find((d) => {
      const st = String(d.data()?.status || '');
      return st === 'pending_payment' || st === 'abandoned';
    });

    const passwordEnc = encryptLeadPassword(password, token);
    const leadRef = reusable ? reusable.ref : db.collection('checkoutLeads').doc();
    const leadId = leadRef.id;

    await leadRef.set(
      {
        email,
        ownerName,
        brandName,
        planId,
        phone,
        cuit,
        status: 'pending_payment',
        passwordEnc,
        source: 'checkout',
        updatedAt: FieldValue.serverTimestamp(),
        ...(reusable ? {} : { createdAt: FieldValue.serverTimestamp() }),
      },
      { merge: true }
    );

    const sandbox = isSandboxToken(token);
    const payerEmail = email;
    const externalReference = leadExternalReference(leadId, planId);
    const backUrl = `${PUBLIC_WEB_URL.replace(/\/$/, '')}/pago/retorno?mp=return&lead=${encodeURIComponent(leadId)}`;

    let preapproval;
    try {
      preapproval = await createPendingPreapproval({
        accessToken: token,
        reason: `Control+ ${planDisplayName(planId)} mensual`,
        externalReference,
        payerEmail,
        amount,
        backUrl,
      });
    } catch (err) {
      logger.error('startPaidCheckoutLead preapproval failed', err);
      throw new HttpsError('failed-precondition', mercadopagoUserMessage(err));
    }

    await leadRef.set(
      {
        mpPreapprovalId: preapproval.id,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    const initPoint = sandbox
      ? preapproval.sandbox_init_point || preapproval.init_point
      : preapproval.init_point || preapproval.sandbox_init_point;

    if (!initPoint) {
      throw new HttpsError(
        'failed-precondition',
        'Mercado Pago no devolvió link de pago. Revisá el Access Token.'
      );
    }

    return {
      ok: true,
      leadId,
      amount,
      currency: 'ARS',
      planId,
      preapprovalId: preapproval.id,
      initPoint,
      sandbox,
    };
  }
);

/** Estado del lead al volver de Mercado Pago (sin auth). */
export const getCheckoutLeadStatus = onCall(
  {
    region: 'southamerica-east1',
  },
  async (request) => {
    const leadId = String((request.data as { leadId?: string })?.leadId || '').trim();
    const markAbandoned = Boolean((request.data as { markAbandoned?: boolean })?.markAbandoned);
    if (!leadId) throw new HttpsError('invalid-argument', 'Falta leadId.');
    const snap = await getFirestore().collection('checkoutLeads').doc(leadId).get();
    if (!snap.exists) {
      return { status: 'missing' as const };
    }
    const data = snap.data() || {};
    let status = String(data.status || 'pending_payment');

    if (status === 'pending_payment' && markAbandoned) {
      await snap.ref.set(
        {
          status: 'abandoned',
          abandonedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          passwordEnc: FieldValue.delete(),
        },
        { merge: true }
      );
      status = 'abandoned';
    }

    if (status === 'converted') {
      return {
        status: 'paid' as const,
        email: data.email || null,
        brandId: data.brandId || null,
      };
    }
    if (status === 'pending_payment') {
      return { status: 'pending' as const, email: data.email || null };
    }
    return { status: 'cancelled' as const, email: data.email || null };
  }
);

/**
 * Inicia contratación Pro/Empresa: crea preapproval pendiente en MP con el monto
 * leído desde Firestore (no desde el cliente) y devuelve init_point.
 */
export const startBrandSubscriptionCheckout = onCall(
  {
    region: 'southamerica-east1',
    secrets: [mpAccessToken],
  },
  async (request) => {
    const uid = requireAuthUid(request);
    const brandId = String((request.data as { brandId?: string })?.brandId || '').trim();
    const planIdRaw = String((request.data as { planId?: string })?.planId || '').trim();
    const planId = normalizePlanId(planIdRaw);
    if (!brandId) throw new HttpsError('invalid-argument', 'Falta brandId.');
    if (planId !== 'pro' && planId !== 'enterprise') {
      throw new HttpsError('invalid-argument', 'Solo se pueden contratar Pro o Empresa.');
    }

    const { brand } = await assertBrandOwnerOrSuper(uid, brandId);
    if (brand.billingExempt === true || brand.customAccess === true) {
      throw new HttpsError(
        'failed-precondition',
        'Este comercio tiene un acuerdo personalizado. Contactá a soporte.'
      );
    }

    const cfg = await ensurePlansConfigDoc();
    const amount = priceForPlan(cfg, planId);
    if (amount == null || amount <= 0) {
      throw new HttpsError('failed-precondition', 'Precio no configurado para este plan.');
    }

    const requestedPayerEmail =
      String((request.data as { payerEmail?: string })?.payerEmail || '').trim() ||
      String(request.auth?.token?.email || brand.email || '').trim();
    if (!requestedPayerEmail || !requestedPayerEmail.includes('@')) {
      throw new HttpsError('invalid-argument', 'Necesitamos un email válido para Mercado Pago.');
    }

    const token = mpAccessToken.value();
    if (!token) {
      throw new HttpsError(
        'failed-precondition',
        'Mercado Pago no está configurado todavía (falta MP_ACCESS_TOKEN).'
      );
    }

    // Prefijo TEST- = sandbox clásico. Credenciales APP_USR- pueden ser test u prod.
    // Si el cliente manda un @testuser.com, lo usamos. Si no, y hay mismatch, reintentamos.
    let sandbox = isSandboxToken(token) || isMpTestPayerEmail(requestedPayerEmail);
    let payerEmail = requestedPayerEmail;
    let sandboxPayerPassword: string | undefined;
    let sandboxPayerNote: string | undefined;

    async function switchToSandboxPayer(reason: string) {
      // Preferir email de prueba que ya mandó el cliente
      if (isMpTestPayerEmail(requestedPayerEmail)) {
        payerEmail = requestedPayerEmail;
        sandbox = true;
        sandboxPayerNote =
          'Modo prueba: en Mercado Pago iniciá sesión con esa cuenta comprador de prueba (y su clave del panel), no con tu Gmail.';
        logger.info('Checkout con pagador de prueba del cliente', {
          brandId,
          reason,
          payerEmail,
        });
        // Guardar para reusos
        await getFirestore()
          .doc('platformConfig/mercadopago')
          .set(
            {
              sandboxPayerEmail: payerEmail,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        return;
      }
      const sandboxPayer = await ensureSandboxPayer(token);
      payerEmail = sandboxPayer.email;
      sandboxPayerPassword = sandboxPayer.password;
      sandbox = true;
      sandboxPayerNote =
        'Modo prueba de Mercado Pago: en el checkout iniciá sesión con el usuario de prueba (email/clave de abajo), no con tu Gmail.';
      logger.info('Checkout con pagador de prueba MP', {
        brandId,
        reason,
        requestedPayerEmail,
        payerEmail,
      });
    }

    if (isMpTestPayerEmail(payerEmail)) {
      sandbox = true;
      sandboxPayerNote =
        'Modo prueba: en Mercado Pago iniciá sesión con la cuenta comprador de prueba, no con tu Gmail.';
    } else if (sandbox) {
      try {
        await switchToSandboxPayer('token_test_prefix');
      } catch (err) {
        logger.error('No se pudo obtener pagador de prueba MP', err);
        throw new HttpsError(
          'failed-precondition',
          'Con credenciales de prueba, pegá el email de un comprador @testuser.com (Developers → Cuentas de prueba → Crear comprador) y reintentá.'
        );
      }
    }

    const externalReference = `${brandId}|${planId}`;
    // Vuelven acá desde MP (pagaron o cancelaron). AuthGate muestra el resultado.
    const backUrl = `${PUBLIC_WEB_URL.replace(/\/$/, '')}/pago/retorno?mp=return`;

    // Si ya hay preapproval activo del mismo plan, reutilizar init_point si está pending
    const existingId = typeof brand.mpPreapprovalId === 'string' ? brand.mpPreapprovalId : '';
    if (existingId) {
      try {
        const existing = await getPreapproval(token, existingId);
        if (existing.status === 'pending' && (existing.init_point || existing.sandbox_init_point)) {
          // Producción: solo init_point. No usar sandbox_init_point solo porque MP lo mande.
          const init = sandbox
            ? existing.sandbox_init_point || existing.init_point
            : existing.init_point;
          if (init) {
            return {
              ok: true,
              amount,
              currency: 'ARS',
              planId,
              preapprovalId: existing.id,
              initPoint: init,
              sandbox,
              reused: true,
              sandboxPayerEmail: sandbox ? payerEmail : undefined,
              sandboxPayerPassword: sandbox ? sandboxPayerPassword : undefined,
              sandboxPayerNote,
            };
          }
        }
      } catch (err) {
        logger.warn('No se pudo reutilizar preapproval', { existingId, err });
      }
    }

    let preapproval;
    try {
      preapproval = await createPendingPreapproval({
        accessToken: token,
        reason: `Control+ ${planDisplayName(planId)} mensual`,
        externalReference,
        payerEmail,
        amount,
        backUrl,
      });
    } catch (err) {
      if (isPayerCollectorMismatch(err)) {
        // Token APP_USR de "Credenciales de prueba" no empieza con TEST- pero el cobrador es sandbox.
        if (!isSandboxToken(token) && !isMpTestPayerEmail(payerEmail)) {
          throw new HttpsError(
            'failed-precondition',
            'Mercado Pago indica que el cobrador es de prueba. En Developers → Tu app → Credenciales de producción, copiá el Access Token y actualizá el secreto MP_ACCESS_TOKEN en Firebase (no el de Prueba).'
          );
        }
        if (!isMpTestPayerEmail(payerEmail)) {
          try {
            await switchToSandboxPayer('payer_collector_mismatch');
          } catch (switchErr) {
            logger.error('No hay pagador de prueba disponible', switchErr);
            throw new HttpsError(
              'failed-precondition',
              'Mercado Pago exige un comprador de prueba. En Developers → Tu app → Cuentas de prueba, creá un Comprador, copiá el email @testuser.com, pegalo en la pantalla de pago y reintentá.'
            );
          }
        }
        try {
          // No reutilizar un preapproval viejo creado con Gmail real
          if (existingId) {
            await getFirestore().collection('brands').doc(brandId).update({
              mpPreapprovalId: FieldValue.delete(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
          preapproval = await createPendingPreapproval({
            accessToken: token,
            reason: `Control+ ${planDisplayName(planId)} mensual`,
            externalReference,
            payerEmail,
            amount,
            backUrl,
          });
        } catch (retryErr) {
          logger.error('Retry con pagador de prueba falló', retryErr);
          throw new HttpsError(
            'failed-precondition',
            mercadopagoUserMessage(retryErr) +
              ' Verificá que el email sea de una cuenta Comprador creada en la misma aplicación de Mercado Pago.'
          );
        }
      } else {
        logger.error('createPendingPreapproval failed', err);
        throw new HttpsError('failed-precondition', mercadopagoUserMessage(err));
      }
    }

    await getFirestore().collection('brands').doc(brandId).update({
      mpPreapprovalId: preapproval.id,
      mpPayerEmail: payerEmail,
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Producción: preferir init_point. sandbox_init_point solo si el token/pagador son de prueba.
    const initPoint = sandbox
      ? preapproval.sandbox_init_point || preapproval.init_point
      : preapproval.init_point || preapproval.sandbox_init_point;

    if (!initPoint) {
      throw new HttpsError(
        'failed-precondition',
        'Mercado Pago no devolvió link de pago. Revisá el Access Token y que la app tenga Suscripciones habilitadas.'
      );
    }

    return {
      ok: true,
      amount,
      currency: 'ARS',
      planId,
      preapprovalId: preapproval.id,
      initPoint,
      sandbox,
      reused: false,
      sandboxPayerEmail: sandbox ? payerEmail : undefined,
      sandboxPayerPassword: sandbox ? sandboxPayerPassword : undefined,
      sandboxPayerNote,
    };
  }
);

/** Pagador de prueba reutilizable (token TEST- + Gmail real no sirven juntos). */
async function ensureSandboxPayer(
  accessToken: string
): Promise<{ email: string; password?: string }> {
  const ref = getFirestore().doc('platformConfig/mercadopago');
  const snap = await ref.get();
  const data = snap.data() || {};
  const stored = String(data.sandboxPayerEmail || '').trim();
  const storedPass = data.sandboxPayerPassword ? String(data.sandboxPayerPassword) : undefined;
  if (stored && isMpTestPayerEmail(stored)) {
    return { email: stored, password: storedPass };
  }

  const created = await createMpTestUser(accessToken);
  await ref.set(
    {
      sandboxPayerEmail: created.email,
      sandboxPayerPassword: created.password || null,
      sandboxPayerId: created.id || null,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return { email: created.email, password: created.password };
}

/** Cancela renovación en MP; el acceso sigue hasta currentPeriodEnd. */
export const cancelBrandSubscription = onCall(
  {
    region: 'southamerica-east1',
    secrets: [mpAccessToken],
  },
  async (request) => {
    const uid = requireAuthUid(request);
    const brandId = String((request.data as { brandId?: string })?.brandId || '').trim();
    if (!brandId) throw new HttpsError('invalid-argument', 'Falta brandId.');
    const { brand } = await assertBrandOwnerOrSuper(uid, brandId);
    const preapprovalId = typeof brand.mpPreapprovalId === 'string' ? brand.mpPreapprovalId : '';
    if (!preapprovalId) {
      throw new HttpsError('failed-precondition', 'No hay suscripción de Mercado Pago para cancelar.');
    }
    const token = mpAccessToken.value();
    await updatePreapprovalStatus(token, preapprovalId, 'cancelled');
    await getFirestore().collection('brands').doc(brandId).update({
      subscriptionStatus: 'cancelled',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { ok: true };
  }
);

/** Webhook MP: reconsulta pago/preapproval y actualiza marca. */
export const mercadopagoWebhook = onRequest(
  {
    region: 'southamerica-east1',
    secrets: [mpAccessToken],
  },
  async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    try {
      const token = mpAccessToken.value();
      const type =
        (req.query?.type as string) ||
        (req.query?.topic as string) ||
        (req.body?.type as string) ||
        (req.body?.topic as string) ||
        '';
      const dataId =
        (req.query?.['data.id'] as string) ||
        (req.body?.data?.id as string) ||
        (req.query?.id as string) ||
        '';

      if (!type || !dataId) {
        res.status(200).json({ ignored: true });
        return;
      }

      const cfg = await loadPlansConfig();

      if (type === 'payment' || type === 'subscription_authorized_payment') {
        const payment = await getPayment(token, String(dataId));
        const ref =
          parseExternalReference(payment.external_reference) ||
          (payment.metadata &&
          typeof payment.metadata === 'object' &&
          typeof (payment.metadata as { brand_id?: string }).brand_id === 'string'
            ? {
                kind: 'brand' as const,
                brandId: String((payment.metadata as { brand_id: string }).brand_id),
                planId: String((payment.metadata as { plan_id?: string }).plan_id || 'pro'),
              }
            : null);

        if (!ref) {
          res.status(200).json({ ignored: true, reason: 'no_ref' });
          return;
        }

        const expected = priceForPlan(cfg, ref.planId);
        if (payment.status === 'approved') {
          if (expected == null || !amountsMatch(payment.transaction_amount, expected)) {
            logger.error('Pago con monto inesperado', {
              paymentId: payment.id,
              paid: payment.transaction_amount,
              expected,
              ref,
            });
            res.status(200).json({ ignored: true, reason: 'amount_mismatch' });
            return;
          }
          const payPayload = {
            amount: Number(payment.transaction_amount),
            currency: payment.currency_id || 'ARS',
            mpPaymentId: String(payment.id),
            mpPreapprovalId: payment.point_of_interaction?.transaction_data?.subscription_id,
            externalReference: payment.external_reference,
            paidAt: payment.date_approved ? new Date(payment.date_approved) : new Date(),
          };
          if (ref.kind === 'lead') {
            await fulfillCheckoutLead({
              leadId: ref.leadId,
              cryptoSecret: token,
              mpPreapprovalId: payPayload.mpPreapprovalId,
              payment: payPayload,
            });
          } else {
            await applyApprovedSubscriptionPayment({
              brandId: ref.brandId,
              planId: ref.planId,
              ...payPayload,
            });
          }
        } else if (['rejected', 'cancelled', 'refunded', 'charged_back'].includes(String(payment.status))) {
          if (ref.kind === 'brand') {
            const brandRef = getFirestore().collection('brands').doc(ref.brandId);
            const brandSnap = await brandRef.get();
            if (brandSnap.exists) {
              const periodEnd = toDate(brandSnap.data()?.currentPeriodEnd);
              if (!periodEnd || periodEnd.getTime() < Date.now()) {
                await brandRef.update({
                  status: 'past_due',
                  subscriptionStatus: 'past_due',
                  updatedAt: FieldValue.serverTimestamp(),
                });
              } else {
                await brandRef.update({
                  subscriptionStatus: 'past_due',
                  updatedAt: FieldValue.serverTimestamp(),
                });
              }
            }
            await getFirestore().collection('subscriptionPayments').doc(String(payment.id)).set(
              {
                brandId: ref.brandId,
                planId: normalizePlanId(ref.planId),
                amount: Number(payment.transaction_amount || 0),
                currency: payment.currency_id || 'ARS',
                status: payment.status === 'rejected' ? 'rejected' : 'cancelled',
                mpPaymentId: String(payment.id),
                externalReference: payment.external_reference || null,
                createdAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          } else {
            await getFirestore()
              .collection('checkoutLeads')
              .doc(ref.leadId)
              .set(
                {
                  status: 'abandoned',
                  lastPaymentStatus: payment.status,
                  abandonedAt: FieldValue.serverTimestamp(),
                  updatedAt: FieldValue.serverTimestamp(),
                  passwordEnc: FieldValue.delete(),
                },
                { merge: true }
              );
          }
        }
        res.status(200).json({ ok: true });
        return;
      }

      if (type === 'subscription_preapproval' || type === 'preapproval') {
        const preapproval = await getPreapproval(token, String(dataId));
        const ref = parseExternalReference(preapproval.external_reference);
        if (ref) {
          if (ref.kind === 'lead') {
            if (preapproval.status === 'authorized' || preapproval.status === 'active') {
              await fulfillCheckoutLead({
                leadId: ref.leadId,
                cryptoSecret: token,
                mpPreapprovalId: preapproval.id,
              });
            } else if (preapproval.status === 'cancelled') {
              await getFirestore()
                .collection('checkoutLeads')
                .doc(ref.leadId)
                .set(
                  {
                    status: 'abandoned',
                    abandonedAt: FieldValue.serverTimestamp(),
                    updatedAt: FieldValue.serverTimestamp(),
                    passwordEnc: FieldValue.delete(),
                  },
                  { merge: true }
                );
            }
          } else {
            const patch: Record<string, unknown> = {
              mpPreapprovalId: preapproval.id,
              updatedAt: FieldValue.serverTimestamp(),
            };
            if (preapproval.status === 'authorized' || preapproval.status === 'active') {
              patch.subscriptionStatus = 'active';
            } else if (preapproval.status === 'cancelled') {
              patch.subscriptionStatus = 'cancelled';
            } else if (preapproval.status === 'paused') {
              patch.subscriptionStatus = 'paused';
            }
            await getFirestore().collection('brands').doc(ref.brandId).update(patch);
          }
        }
        res.status(200).json({ ok: true });
        return;
      }

      res.status(200).json({ ignored: true });
    } catch (err) {
      logger.error('mercadopagoWebhook error', err);
      res.status(500).json({ error: 'retry' });
    }
  }
);

/** Diario: pasa a read_only los trials/periodos vencidos; avisa inactividad. */
export const reconcileSubscriptionsDaily = onSchedule(
  {
    schedule: '15 3 * * *',
    timeZone: 'America/Argentina/Buenos_Aires',
    region: 'southamerica-east1',
  },
  async () => {
    const db = getFirestore();
    const snap = await db.collection('brands').get();
    const now = new Date();
    let expired = 0;
    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      if (data.billingExempt === true || data.customAccess === true) continue;
      const changed = await markBrandReadOnlyIfExpired(docSnap.id, now);
      if (changed) expired += 1;

      // Inactividad 3 meses (no cancela MP acá — solo marca inactive si no hay pago vigente)
      const last =
        toDate(data.lastActivityAt) || toDate(data.updatedAt) || toDate(data.createdAt);
      if (!last) continue;
      const inactiveLimit = new Date(now);
      inactiveLimit.setMonth(inactiveLimit.getMonth() - 3);
      const periodEnd = toDate(data.currentPeriodEnd) || toDate(data.planExpiresAt);
      const hasPaidPeriod = periodEnd && periodEnd.getTime() >= now.getTime();
      if (last.getTime() < inactiveLimit.getTime() && !hasPaidPeriod && data.status !== 'inactive') {
        await docSnap.ref.update({
          status: 'inactive',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
    logger.info('reconcileSubscriptionsDaily', { expired, brands: snap.size });
  }
);

/** Superadmin: marcar acceso personalizado / asignar plan sin MP. */
export const adminSetBrandBilling = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    await requireSuperAdmin(uid, request.auth?.token?.email as string | undefined);
    const data = (request.data || {}) as {
      brandId?: string;
      planId?: string;
      status?: string;
      billingExempt?: boolean;
      customAccess?: boolean;
      currentPeriodEndIso?: string | null;
      trialEndsAtIso?: string | null;
    };
    const brandId = String(data.brandId || '').trim();
    if (!brandId) throw new HttpsError('invalid-argument', 'Falta brandId.');
    const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
    if (data.planId) patch.planId = normalizePlanId(data.planId);
    if (data.status) patch.status = data.status;
    if (typeof data.billingExempt === 'boolean') {
      patch.billingExempt = data.billingExempt;
      patch.customAccess = data.billingExempt;
    }
    if (typeof data.customAccess === 'boolean') {
      patch.customAccess = data.customAccess;
      if (data.customAccess) patch.billingExempt = true;
    }
    if (data.currentPeriodEndIso === null) patch.currentPeriodEnd = null;
    else if (data.currentPeriodEndIso) {
      patch.currentPeriodEnd = Timestamp.fromDate(new Date(data.currentPeriodEndIso));
      patch.planExpiresAt = patch.currentPeriodEnd;
    }
    if (data.trialEndsAtIso === null) patch.trialEndsAt = null;
    else if (data.trialEndsAtIso) {
      patch.trialEndsAt = Timestamp.fromDate(new Date(data.trialEndsAtIso));
    }
    await getFirestore().collection('brands').doc(brandId).update(patch);
    return { ok: true };
  }
);

/**
 * Superadmin: crea una marca nueva con dueño (Auth + perfil).
 */
export const adminCreateBrand = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    await requireSuperAdmin(uid, request.auth?.token?.email as string | undefined);
    const data = (request.data || {}) as {
      brandName?: string;
      ownerName?: string;
      email?: string;
      password?: string;
      phone?: string;
      planId?: string;
      status?: string;
      billingExempt?: boolean;
    };

    const brandName = String(data.brandName || '').trim();
    const ownerName = String(data.ownerName || '').trim();
    const email = String(data.email || '')
      .trim()
      .toLowerCase();
    const password = String(data.password || '');
    const phone = String(data.phone || '').trim() || null;
    const planId = normalizePlanId(String(data.planId || 'starter'));
    const billingExempt = data.billingExempt === true;
    const statusRaw = String(data.status || '').trim();

    if (brandName.length < 2) {
      throw new HttpsError('invalid-argument', 'Ingresá el nombre de la marca.');
    }
    if (ownerName.length < 2) {
      throw new HttpsError('invalid-argument', 'Ingresá el nombre del dueño.');
    }
    if (!email.includes('@')) {
      throw new HttpsError('invalid-argument', 'Ingresá un email válido.');
    }
    if (password.length < 6) {
      throw new HttpsError('invalid-argument', 'La contraseña debe tener al menos 6 caracteres.');
    }
    if (await authEmailExists(email)) {
      throw new HttpsError('already-exists', 'Ese email ya tiene cuenta en Control+.');
    }

    const db = getFirestore();
    const createdUser = await getAuth().createUser({
      email,
      password,
      displayName: ownerName,
      emailVerified: false,
    });
    const ownerUid = createdUser.uid;

    let slug = slugifyBrandName(brandName);
    const slugHit = await db.collection('brands').where('slug', '==', slug).limit(1).get();
    if (!slugHit.empty) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;

    const brandRef = db.collection('brands').doc();
    const brandId = brandRef.id;
    const now = new Date();
    const isTrial = planId === 'starter' && !billingExempt;
    const trial = buildTrialFields(now);
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + 1);

    let status = statusRaw || (isTrial ? 'trial' : billingExempt ? 'active' : 'active');
    if (!['active', 'trial', 'past_due', 'read_only', 'inactive', 'suspended'].includes(status)) {
      status = isTrial ? 'trial' : 'active';
    }

    await brandRef.set({
      name: brandName,
      slug,
      ownerUid,
      planId: isTrial ? 'starter' : planId,
      status,
      subscriptionStatus: isTrial
        ? 'trialing'
        : billingExempt
          ? 'active'
          : status === 'past_due'
            ? 'past_due'
            : 'active',
      trialStartedAt: isTrial ? trial.trialStartedAt : null,
      trialEndsAt: isTrial ? trial.trialEndsAt : null,
      planExpiresAt: isTrial
        ? trial.planExpiresAt
        : billingExempt || status === 'active'
          ? Timestamp.fromDate(periodEnd)
          : null,
      currentPeriodStart:
        !isTrial && (billingExempt || status === 'active') ? Timestamp.fromDate(now) : null,
      currentPeriodEnd:
        !isTrial && (billingExempt || status === 'active') ? Timestamp.fromDate(periodEnd) : null,
      billingExempt,
      customAccess: billingExempt,
      lastActivityAt: Timestamp.fromDate(now),
      inviteCode: randomBytesInvite(),
      phone,
      email,
      cuit: null,
      logoUrl: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdByUid: uid,
      createdFrom: 'platform',
    });

    await db.collection('users').doc(ownerUid).set({
      email,
      name: ownerName,
      role: 'owner',
      brandId,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
    });

    await getAuth().setCustomUserClaims(ownerUid, {
      brandId,
      role: 'owner',
      active: true,
    });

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
      await db.collection('users').doc(ownerUid).set({ branchId: branchRef.id }, { merge: true });
    } catch (err) {
      logger.warn('adminCreateBrand: no se pudo crear sucursal', { brandId, err });
    }

    logger.info('Marca creada por superadmin', { brandId, email, by: uid });
    return { ok: true, brandId, ownerUid, email, slug };
  }
);

function randomBytesInvite(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

/** Superadmin: leads de checkout (clientes Control+, sin password). */
export const listPlatformCheckoutLeads = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    await requireSuperAdmin(uid, request.auth?.token?.email as string | undefined);
    const snap = await getFirestore().collection('checkoutLeads').limit(400).get();
    const leads = snap.docs
      .map((d) => {
        const data = d.data() || {};
        const createdAt = toDate(data.createdAt);
        const abandonedAt = toDate(data.abandonedAt);
        const convertedAt = toDate(data.convertedAt);
        const updatedAt = toDate(data.updatedAt);
        return {
          id: d.id,
          email: String(data.email || ''),
          ownerName: String(data.ownerName || ''),
          brandName: String(data.brandName || ''),
          planId: String(data.planId || ''),
          phone: data.phone ? String(data.phone) : null,
          cuit: data.cuit ? String(data.cuit) : null,
          status: String(data.status || 'pending_payment'),
          brandId: data.brandId ? String(data.brandId) : null,
          createdAt: createdAt ? createdAt.toISOString() : null,
          abandonedAt: abandonedAt ? abandonedAt.toISOString() : null,
          convertedAt: convertedAt ? convertedAt.toISOString() : null,
          updatedAt: updatedAt ? updatedAt.toISOString() : null,
        };
      })
      .sort((a, b) => {
        const ta = a.updatedAt || a.createdAt || '';
        const tb = b.updatedAt || b.createdAt || '';
        return tb.localeCompare(ta);
      });
    return { leads };
  }
);

/**
 * Superadmin: elimina una marca y las cuentas Auth/perfiles asociados.
 * Advance Coat no se puede borrar.
 */
export const adminDeleteBrand = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    await requireSuperAdmin(uid, request.auth?.token?.email as string | undefined);
    const brandId = String((request.data as { brandId?: string })?.brandId || '').trim();
    const confirm = String((request.data as { confirm?: string })?.confirm || '').trim();
    if (!brandId) throw new HttpsError('invalid-argument', 'Falta brandId.');
    if (confirm !== 'ELIMINAR') {
      throw new HttpsError('invalid-argument', 'Para confirmar, enviá confirm: "ELIMINAR".');
    }
    if (brandId === ADVANCE_BRAND_ID) {
      throw new HttpsError(
        'failed-precondition',
        'Advance Coat no se puede eliminar desde el panel.'
      );
    }

    const db = getFirestore();
    const brandRef = db.collection('brands').doc(brandId);
    const brandSnap = await brandRef.get();
    if (!brandSnap.exists) {
      throw new HttpsError('not-found', 'Esa marca no existe.');
    }

    const members = await db.collection('users').where('brandId', '==', brandId).get();
    const uids = members.docs.map((d) => d.id);
    // Por si el dueño quedó sin brandId en el perfil
    const ownerUid = String(brandSnap.data()?.ownerUid || '').trim();
    if (ownerUid && !uids.includes(ownerUid)) uids.push(ownerUid);

    for (const memberUid of uids) {
      try {
        await db.collection('users').doc(memberUid).delete();
      } catch (err) {
        logger.warn('No se pudo borrar perfil al eliminar marca', { memberUid, brandId, err });
      }
      try {
        await getAuth().deleteUser(memberUid);
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code !== 'auth/user-not-found') {
          logger.warn('No se pudo borrar Auth user al eliminar marca', { memberUid, brandId, err });
        }
      }
    }

    // Sucursales de la marca
    try {
      const branches = await db.collection('branches').where('brandId', '==', brandId).get();
      const batch = db.batch();
      for (const docSnap of branches.docs) batch.delete(docSnap.ref);
      if (!branches.empty) await batch.commit();
    } catch (err) {
      logger.warn('No se pudieron borrar sucursales', { brandId, err });
    }

    await brandRef.delete();
    logger.info('Marca eliminada por superadmin', { brandId, by: uid, users: uids.length });
    return { ok: true, deletedUsers: uids.length };
  }
);

/**
 * El dueño elimina su cuenta Auth + perfil.
 * Si es dueño de la marca (y no es Advance), la marca queda inactive y los empleados se desactivan.
 */
export const deleteMyAccount = onCall(
  { region: 'southamerica-east1' },
  async (request) => {
    const uid = requireAuthUid(request);
    const confirm = String((request.data as { confirm?: string })?.confirm || '').trim();
    if (confirm !== 'ELIMINAR') {
      throw new HttpsError(
        'invalid-argument',
        'Para confirmar, enviá confirm: "ELIMINAR".'
      );
    }

    const db = getFirestore();
    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    const profile = userSnap.data() || {};
    const role = String(profile.role || '');
    const brandId = typeof profile.brandId === 'string' ? profile.brandId : '';

    if (role === 'super_admin') {
      throw new HttpsError(
        'failed-precondition',
        'Las cuentas de plataforma no se eliminan desde acá.'
      );
    }

    if (brandId && brandId !== ADVANCE_BRAND_ID && role === 'owner') {
      const brandRef = db.collection('brands').doc(brandId);
      const brandSnap = await brandRef.get();
      if (brandSnap.exists && brandSnap.data()?.ownerUid === uid) {
        await brandRef.update({
          status: 'inactive',
          subscriptionStatus: 'cancelled',
          deletedAt: FieldValue.serverTimestamp(),
          deletedByUid: uid,
          updatedAt: FieldValue.serverTimestamp(),
        });
        const members = await db.collection('users').where('brandId', '==', brandId).get();
        const batch = db.batch();
        for (const docSnap of members.docs) {
          if (docSnap.id === uid) continue;
          batch.update(docSnap.ref, {
            active: false,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }

    if (userSnap.exists) {
      await userRef.delete();
    }

    try {
      await getAuth().deleteUser(uid);
    } catch (err) {
      logger.error('No se pudo borrar Auth user', { uid, err });
      throw new HttpsError(
        'internal',
        'Se limpió el perfil pero no se pudo borrar la sesión Auth. Cerrá sesión y contactá soporte.'
      );
    }

    return { ok: true };
  }
);
