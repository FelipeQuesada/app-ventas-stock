import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Copy, RefreshCw } from 'lucide-react';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import {
  DEFAULT_BRAND_ID,
  PLAN_DEFINITIONS,
  TELEGRAM_BOT_USERNAME,
  isSuperAdminRole,
} from '@advance-coat/shared';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import {
  updateBrand,
  ensureBrandInviteCode,
  regenerateBrandInviteCode,
} from '../services/brands';
import { resendVerificationEmail } from '../services/auth';
import { storage } from '../lib/firebase';
import { ImageDropzone } from '../components/ImageDropzone';
import { PaymentMethodsEditor } from '../components/PaymentMethodsEditor';

const ADVANCE_LOGO_PATH = '/logo-advance.png';

function normalizeHexColor(value: string): string | null {
  const raw = value.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(raw)) return raw.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toUpperCase();
  }
  return null;
}

export function BrandSettingsPage() {
  const { user, profile, emailVerified, refreshUser } = useAuth();
  const { brand, isBrandAdmin, limits, refreshBrand } = useBrand();
  const isSuperAdmin = isSuperAdminRole(profile?.role);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#2E6B8E');
  const [secondaryColor, setSecondaryColor] = useState('#84B1CE');
  const [inviteCode, setInviteCode] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [telegramEnabled, setTelegramEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [mailBusy, setMailBusy] = useState(false);
  const [mailMsg, setMailMsg] = useState('');

  useEffect(() => {
    if (!brand) return;
    setName(brand.name ?? '');
    setPhone(brand.phone ?? '');
    setWhatsapp(brand.whatsapp ?? brand.phone ?? '');
    setPrimaryColor(brand.primaryColor || (brand.id === DEFAULT_BRAND_ID ? '#2E6B8E' : '#1e293b'));
    setSecondaryColor(
      brand.secondaryColor || (brand.id === DEFAULT_BRAND_ID ? '#84B1CE' : '#94a3b8')
    );
    setInviteCode(brand.inviteCode ?? '');
    setTelegramChatId(brand.telegramChatId ?? '');
    setTelegramEnabled(brand.telegramEnabled !== false);
  }, [
    brand?.id,
    brand?.name,
    brand?.phone,
    brand?.whatsapp,
    brand?.primaryColor,
    brand?.secondaryColor,
    brand?.inviteCode,
    brand?.telegramChatId,
    brand?.telegramEnabled,
  ]);

  useEffect(() => {
    if (!brand?.id || brand.inviteCode) return;
    let cancelled = false;
    void ensureBrandInviteCode(brand.id)
      .then(async (code) => {
        if (cancelled) return;
        setInviteCode(code);
        await refreshBrand();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [brand?.id, brand?.inviteCode, refreshBrand]);

  if (!isBrandAdmin) return <Navigate to="/app" replace />;
  if (!brand) return <div className="muted">Cargando marca…</div>;

  const isAdvance = brand.id === DEFAULT_BRAND_ID;
  const logoPreview = brand.logoUrl || (isAdvance ? ADVANCE_LOGO_PATH : null);

  async function uploadLogoBlob(blob: Blob, filename: string) {
    if (!brand || !user) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const path = `brands/${brand.id}/logo-${Date.now()}-${filename}`;
      const storageRef = ref(storage, path);
      const contentType = blob.type?.startsWith('image/') ? blob.type : 'image/jpeg';
      await uploadBytes(storageRef, blob, { contentType });
      const url = await getDownloadURL(storageRef);
      await updateBrand(brand.id, { logoUrl: url });
      await refreshBrand();
      setMessage('Logo actualizado.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveBrand(e: React.FormEvent) {
    e.preventDefault();
    if (!brand) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const primary = normalizeHexColor(primaryColor);
      const secondary = normalizeHexColor(secondaryColor);
      if (!primary || !secondary) {
        throw new Error('Elegí dos colores válidos (formato #RRGGBB).');
      }
      await updateBrand(brand.id, {
        name: name.trim(),
        phone: phone.trim() || null,
        whatsapp: whatsapp.trim() || null,
        primaryColor: primary,
        secondaryColor: secondary,
      });
      await refreshBrand();
      setMessage('Marca actualizada.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoFile(file: File) {
    await uploadLogoBlob(file, file.name.replace(/[^\w.-]+/g, '_') || 'logo.jpg');
  }

  async function handleUseAdvanceLogo() {
    try {
      const res = await fetch(ADVANCE_LOGO_PATH);
      if (!res.ok) throw new Error('No se pudo cargar el logo de Advance');
      const blob = await res.blob();
      await uploadLogoBlob(blob, 'logo-advance.png');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleCopyInvite() {
    if (!inviteCode) return;
    try {
      await navigator.clipboard.writeText(inviteCode);
      setMessage('Código copiado.');
      setError('');
    } catch {
      setError('No se pudo copiar el código.');
    }
  }

  async function handleRegenerateInvite() {
    if (!brand) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const code = await regenerateBrandInviteCode(brand.id);
      setInviteCode(code);
      await refreshBrand();
      setMessage('Código regenerado. El anterior deja de valer.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const plan = PLAN_DEFINITIONS[brand.planId] ?? PLAN_DEFINITIONS.starter;
  const canConfigurePayments = isAdvance || limits.multiPayment;
  const canConfigureTelegram = limits.telegram;

  async function handleSaveTelegram() {
    if (!brand || !canConfigureTelegram) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const chat = telegramChatId.trim();
      await updateBrand(brand.id, {
        telegramChatId: chat || null,
        telegramEnabled,
      });
      await refreshBrand();
      setMessage(
        isAdvance
          ? 'Preferencia de Telegram guardada. Advance usa el bot global de Control+.'
          : chat
            ? 'Telegram conectado. Los cierres de caja avisarán a ese grupo.'
            : 'Telegram guardado sin chat: no se enviarán avisos hasta cargar el ID.'
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="brand-settings-page">
      <div className="brand-settings-main">
      {!emailVerified && !isSuperAdmin ? (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 className="card-title">Confirmá tu correo</h3>
          <p className="muted" style={{ marginBottom: 12 }}>
            Te enviamos un mail a <strong>{user?.email}</strong>. Revisá también spam. No bloquea el
            uso del panel, pero conviene confirmarlo.
          </p>
          {mailMsg ? <p className="muted">{mailMsg}</p> : null}
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={mailBusy}
              onClick={() => {
                setMailBusy(true);
                setMailMsg('');
                void resendVerificationEmail()
                  .then(() => setMailMsg('Listo: revisá bandeja y spam.'))
                  .catch((err) =>
                    setMailMsg(err instanceof Error ? err.message : 'No se pudo reenviar')
                  )
                  .finally(() => setMailBusy(false));
              }}
            >
              {mailBusy ? 'Enviando…' : 'Reenviar correo'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={mailBusy}
              onClick={() => {
                setMailBusy(true);
                void refreshUser()
                  .then((fresh) => {
                    setMailMsg(
                      fresh?.emailVerified
                        ? 'Correo confirmado.'
                        : 'Todavía no figura confirmado. Abrí el link del mail y volvé a probar.'
                    );
                  })
                  .finally(() => setMailBusy(false));
              }}
            >
              Ya confirmé
            </button>
          </div>
        </div>
      ) : null}

      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-title">Tu marca</h3>
        <p className="muted">
          Plan: <strong>{plan.name}</strong> · Estado: {brand.status}
        </p>
        <p style={{ marginTop: 8 }}>
          <Link to="/billing" className="btn btn-secondary btn-sm">
            Plan y suscripción
          </Link>
        </p>

        <form onSubmit={handleSaveBrand} style={{ marginTop: 16 }}>
          <div className="field">
            <label htmlFor="brandName">Nombre</label>
            <input id="brandName" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="brandWhatsapp">WhatsApp de la marca</label>
            <input
              id="brandWhatsapp"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="11 5771 5316"
              inputMode="tel"
            />
            <p className="caja-hint">
              Se usa al compartir cierres de caja y en el pie de presupuestos / tickets.
            </p>
          </div>
          <div className="field">
            <label htmlFor="brandPhone">Teléfono (opcional)</label>
            <input
              id="brandPhone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Si es distinto al WhatsApp"
              inputMode="tel"
            />
          </div>

          <ImageDropzone
            label="Logo de la marca"
            previewUrl={logoPreview}
            previewAlt={brand.name}
            disabled={saving}
            onFile={(file) => void handleLogoFile(file)}
          />
          <p className="caja-hint">
            Este logo aparece en los presupuestos. Si no hay uno, se muestra solo el nombre
            {isAdvance ? ' (Advance puede usar el logo guardado).' : '.'}
          </p>

          {isAdvance && !brand.logoUrl ? (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ marginTop: 12 }}
              disabled={saving}
              onClick={() => void handleUseAdvanceLogo()}
            >
              Usar logo Advance guardado
            </button>
          ) : null}

          <div className="row" style={{ gap: 16, marginTop: 16, flexWrap: 'wrap' }}>
            <div className="field" style={{ margin: 0, minWidth: 160 }}>
              <label htmlFor="brandPrimaryColor">Color principal</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  id="brandPrimaryColor"
                  type="color"
                  value={normalizeHexColor(primaryColor) || '#1e293b'}
                  onChange={(e) => setPrimaryColor(e.target.value.toUpperCase())}
                  style={{ width: 48, height: 36, padding: 0, border: 'none', cursor: 'pointer' }}
                />
                <input
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  placeholder="#1E293B"
                  style={{ flex: 1, minWidth: 0 }}
                />
              </div>
            </div>
            <div className="field" style={{ margin: 0, minWidth: 160 }}>
              <label htmlFor="brandSecondaryColor">Color secundario</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  id="brandSecondaryColor"
                  type="color"
                  value={normalizeHexColor(secondaryColor) || '#94a3b8'}
                  onChange={(e) => setSecondaryColor(e.target.value.toUpperCase())}
                  style={{ width: 48, height: 36, padding: 0, border: 'none', cursor: 'pointer' }}
                />
                <input
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  placeholder="#94A3B8"
                  style={{ flex: 1, minWidth: 0 }}
                />
              </div>
            </div>
          </div>
          <p className="caja-hint">
            Se usan en el encabezado, tabla y pie de los presupuestos PDF.
          </p>
          <div
            aria-hidden
            style={{
              marginTop: 10,
              display: 'flex',
              height: 36,
              borderRadius: 10,
              overflow: 'hidden',
              border: '1px solid rgba(15,23,42,0.08)',
            }}
          >
            <div style={{ flex: 1, background: normalizeHexColor(primaryColor) || '#1e293b' }} />
            <div style={{ flex: 1, background: normalizeHexColor(secondaryColor) || '#94a3b8' }} />
          </div>

          <button className="btn btn-primary" type="submit" disabled={saving} style={{ marginTop: 16 }}>
            {saving ? 'Guardando…' : 'Guardar marca'}
          </button>
        </form>
      </div>
      </div>

      <div className="brand-settings-side">
      <PaymentMethodsEditor
        brand={brand}
        canConfigure={canConfigurePayments}
        onSaved={refreshBrand}
      />

      {canConfigureTelegram ? (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 className="card-title">Avisos por Telegram</h3>
          {isAdvance ? (
            <p className="muted" style={{ marginTop: 0 }}>
              Advance ya tiene el grupo conectado por nosotros. Acá solo podés pausar o reactivar
              los avisos de ventas y cierres de caja.
            </p>
          ) : (
            <>
              <p style={{ marginTop: 0 }}>
                Control+ puede mandar un mensajito a un <strong>grupo de Telegram</strong> de tu
                negocio cada vez que hay una venta o un cierre de caja. Así el dueño o el equipo se
                enteran sin abrir la app.
              </p>
              <p className="muted">
                No hace falta saber de tecnología: seguí estos pasos una sola vez.
              </p>
              <ol className="telegram-steps">
                <li>
                  En el celular, abrí <strong>Telegram</strong> y creá un grupo nuevo (por ejemplo
                  “Avisos del local”). Sumá a las personas que quieras que vean los avisos.
                </li>
                <li>
                  Dentro del grupo, tocá el nombre del grupo → <strong>Agregar miembros</strong> y
                  buscá{' '}
                  {TELEGRAM_BOT_USERNAME ? (
                    <>
                      <strong>@{TELEGRAM_BOT_USERNAME}</strong> (el bot de avisos de Control+)
                    </>
                  ) : (
                    <>
                      el bot de avisos de Control+ (si no sabés el nombre exacto, escribinos a{' '}
                      <a href="mailto:controlmasempresa@gmail.com">controlmasempresa@gmail.com</a>)
                    </>
                  )}
                  . Sumalo al grupo.
                </li>
                <li>
                  Para obtener el <strong>número del grupo</strong> (chat ID): sumá también un bot
                  auxiliar tipo <strong>@userinfobot</strong> o <strong>@RawDataBot</strong> al
                  mismo grupo; te responde un número que empieza con <code>-100</code>. Ese es el
                  que necesitás. Después podés sacar el bot auxiliar.
                </li>
                <li>
                  Pegá ese número acá abajo, dejá tildado “Enviar avisos” y tocá{' '}
                  <strong>Guardar</strong>. Listo: los próximos avisos van a ese grupo.
                </li>
              </ol>
              {limits.telegramAssisted ? (
                <p className="caja-hint">
                  En plan Empresa también lo podemos configurar nosotros: mandanos el link o el
                  nombre del grupo por WhatsApp / mail.
                </p>
              ) : (
                <p className="caja-hint">
                  Si te trabás, escribinos y te ayudamos a conectarlo.
                </p>
              )}
            </>
          )}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginTop: 12,
            }}
          >
            <input
              type="checkbox"
              checked={telegramEnabled}
              disabled={saving}
              onChange={(e) => setTelegramEnabled(e.target.checked)}
            />
            <span>Enviar avisos de ventas y cierres de caja</span>
          </label>
          {!isAdvance ? (
            <div className="field" style={{ marginTop: 12 }}>
              <label htmlFor="telegramChatId">Número del grupo (chat ID)</label>
              <input
                id="telegramChatId"
                value={telegramChatId}
                onChange={(e) => setTelegramChatId(e.target.value)}
                placeholder="Ej: -1001234567890"
                disabled={saving}
                inputMode="text"
                autoComplete="off"
              />
              <p className="caja-hint">
                Es el código interno del grupo, no el nombre. Si no lo tenés, pedinoslo y lo
                buscamos juntos.
              </p>
            </div>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            style={{ marginTop: 16 }}
            disabled={saving}
            onClick={() => void handleSaveTelegram()}
          >
            {saving ? 'Guardando…' : 'Guardar Telegram'}
          </button>
        </div>
      ) : (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 className="card-title">Avisos por Telegram</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            En Pro y Empresa podés recibir avisos de ventas y cierres en un grupo de Telegram.
            En el plan Inicio esta conexión no está incluida.
          </p>
        </div>
      )}

      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-title">Código para empleados</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Compartí este código para que un empleado se registre solo en{' '}
          <strong>/join</strong>. Después lo validás en Usuarios.
        </p>
        <div
          className="row"
          style={{
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            marginTop: 12,
          }}
        >
          <code
            style={{
              fontSize: 22,
              letterSpacing: '0.18em',
              fontWeight: 700,
              padding: '10px 14px',
              borderRadius: 10,
              background: 'var(--bg-muted, #eef2f7)',
              minWidth: 140,
              textAlign: 'center',
            }}
          >
            {inviteCode || '······'}
          </code>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!inviteCode || saving}
            onClick={() => void handleCopyInvite()}
          >
            <Copy size={14} /> Copiar
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={saving}
            onClick={() => void handleRegenerateInvite()}
          >
            <RefreshCw size={14} /> Regenerar
          </button>
        </div>
      </div>
      </div>

      <div className="brand-settings-status">
        {message && <p className="success-text">{message}</p>}
        {error && <p className="error-text">{error}</p>}
      </div>
    </div>
  );
}
