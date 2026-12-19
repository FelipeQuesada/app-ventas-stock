# Informe: planes, prueba de 3 meses y Mercado Pago — Control+

Fecha: 18/12/2026  
Alcance: web, móvil (gates), Cloud Functions, Firestore rules, panel superadmin.

## 1. Funcionalidades implementadas

- Catálogo único de planes en `shared` (Inicio / Pro / Empresa / A medida) con límites y precios públicos.
- Precios Pro **$25.000** y Empresa **$65.000** ARS/mes (sobrescribibles en Firestore `platformConfig/plans`).
- Prueba gratuita Inicio: **3 meses calendario** desde el alta (sin tarjeta).
- Estado de suscripción en la marca: trial, active, read_only, past_due, inactive, suspended.
- Acceso personalizado (`billingExempt` / `customAccess`) para no aplicar precios/restricciones públicas (Advance y acuerdos previos).
- Checkout de suscripción mensual Mercado Pago (`/preapproval` pendiente → `init_point`); el **monto lo define el servidor**.
- Webhook `mercadopagoWebhook` que reconsulta el pago en MP, valida monto/moneda/referencia y evita duplicados.
- Cancelación de renovación con acceso hasta fin del período abonado.
- Job diario `reconcileSubscriptionsDaily` (vencimientos → solo lectura; inactividad 3 meses → inactive).
- UI: landing actualizada, `/billing`, avisos 15/7/1 días, modo consulta, verificación de email.
- Panel `/platform`: stats (comercios, trial, pagos, ingreso estimado), edición de precios, planes, estados y acceso personalizado.
- Script de migración **sin apply automático**: `scripts/migrate-trial-policy.mjs`.

## 2. Archivos creados / modificados (principales)

### Creados
- `shared/src/utils/subscription.ts`
- `functions/src/mercadopago.ts`
- `functions/src/billing.ts`
- `functions/src/sharedPlans.ts`
- `web/src/services/billing.ts`
- `web/src/pages/BillingPage.tsx`
- `scripts/migrate-trial-policy.mjs`
- `docs/informe-suscripciones-control-plus.md`

### Modificados
- `shared/src/constants/plans.ts`, `shared/src/types/index.ts`, `shared/src/index.ts`
- `functions/src/index.ts`
- `firebase/firestore.rules` (+ copia `mobile/firebase/firestore.rules`)
- `web/src/services/brands.ts`, `web/src/services/auth.ts`
- `web/src/context/BrandContext.tsx`, `web/src/components/AuthGate.tsx`
- `web/src/pages/LandingPage.tsx`, `BrandSettingsPage.tsx`, `platform/PlatformBrandsPage.tsx`, `App.tsx`
- `mobile/services/brands.ts`, `mobile/context/BrandContext.tsx`

## 3. Colecciones y campos Firebase

### `brands/{brandId}` (nuevos / relevantes)
| Campo | Uso |
|-------|-----|
| `planId` | starter / pro / enterprise / custom |
| `status` | trial / active / read_only / past_due / inactive / suspended |
| `trialStartedAt`, `trialEndsAt` | Prueba 3 meses |
| `currentPeriodStart`, `currentPeriodEnd`, `planExpiresAt` | Período pago |
| `subscriptionStatus` | trialing / active / past_due / cancelled / paused / expired |
| `mpPreapprovalId`, `mpPayerEmail` | Suscripción MP |
| `billingExempt`, `customAccess` | Acuerdos personalizados |
| `lastActivityAt`, `inactivityWarnedAt` | Inactividad |

### `platformConfig/plans`
- `prices.pro`, `prices.enterprise`, `currency`, `updatedAt`, `updatedBy`

### `subscriptionPayments/{mpPaymentId}`
- Historial de cobros (escrito solo por Functions)

## 4. Relaciones

```
User (owner) ──ownerUid──> Brand
Brand.planId ──> PLAN_DEFINITIONS / platformConfig.prices
Brand.mpPreapprovalId ──> Mercado Pago preapproval
subscriptionPayments.brandId ──> Brand
Webhook MP ──reconsulta──> payment/preapproval ──actualiza──> Brand + subscriptionPayments
```

## 5. Servicios externos

- **Firebase Auth** (email/password + verificación de correo)
- **Firestore** + **Cloud Functions** (southamerica-east1)
- **Mercado Pago** Suscripciones (`/preapproval`, `/v1/payments`)

## 6. Reglas de seguridad

- El dueño/admin **no puede** cambiar campos de billing (`planId`, `status`, trial/periodos, MP, exempt).
- Writes operativos (ventas, productos, caja, etc.) bloqueados si la marca no está `active`/`trial` (salvo `billingExempt`).
- `subscriptionPayments`: lectura admin de marca / superadmin; escritura solo servidor.
- `platformConfig`: lectura autenticada; escritura solo superadmin.

## 7. Variables de entorno / secrets pendientes

| Nombre | Dónde | Notas |
|--------|-------|--------|
| `MP_ACCESS_TOKEN` | Secret Functions | Usar `TEST-…` primero. Luego producción. |
| `CONTROL_PLUS_WEB_URL` | Env Functions (opcional) | Default `https://control-plus.vercel.app` para `back_url` |
| Webhooks MP | Panel MP | URL: `https://southamerica-east1-<PROJECT>.cloudfunctions.net/mercadopagoWebhook` — tópicos payment + subscription_preapproval + subscription_authorized_payment |
| Acreditación 35 días | Cuenta MP | Configurar en el panel de Mercado Pago (no se suma comisión al precio) |

Comandos sugeridos:

```bash
firebase functions:secrets:set MP_ACCESS_TOKEN
firebase deploy --only functions,firestore:rules
```

## 8. Pruebas realizadas en este entorno

- Typecheck `shared`, `functions`, `web`: OK.
- Integración real Mercado Pago: **pendiente** (falta cargar `MP_ACCESS_TOKEN`).
- Migración producción: **no ejecutada** (solo script dry-run preparado).
- Email de aviso 15 días antes de inactividad: **pendiente** (hoy se marca `inactive`; falta SMTP/provider).
- Offline + vencimiento estricto por reloj de servidor en cola móvil: gates de entitlement listos; endurecer cola offline queda como follow-up.

## 9. Pendientes para vos

1. Pasar el `MP_ACCESS_TOKEN` (sandbox) y desplegar Functions + rules.
2. Configurar webhooks en la aplicación de Mercado Pago.
3. Revisar dry-run de `node scripts/migrate-trial-policy.mjs` y autorizar `--apply`.
4. Confirmar URL pública exacta de Control+ para `back_url`.
5. Probar contratación Pro/Empresa en sandbox y un webhook de pago aprobado.
