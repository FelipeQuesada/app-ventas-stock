import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { isSuperAdminRole } from '@advance-coat/shared';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import {
  TOUR_EVENT,
  clearTourReplay,
  hasSeenTour,
  hasTourReplay,
  isNewAccount,
  markTourSeen,
} from '../lib/tour';

type TourStep = {
  title: string;
  text: string;
  to?: string;
};

export function FirstVisitTour() {
  const { user, profile } = useAuth();
  const { limits, isBrandAdmin } = useBrand();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  const steps = useMemo(() => {
    const list: TourStep[] = [
      {
        title: 'Bienvenido a Control+',
        text: 'Acá vendés, controlás el stock y cerrás la caja sin planillas. Te muestro para qué sirve cada parte.',
        to: '/app',
      },
      {
        title: 'Inicio',
        text: 'En Inicio ves las ventas de hoy, la recaudación del mes, el ticket promedio y si hay productos con stock bajo.',
        to: '/app',
      },
      {
        title: 'Productos',
        text: 'Cargá lo que vendés: nombre, precio y stock. Después, cada venta descuenta unidades sola.',
        to: '/products',
      },
      {
        title: 'Nueva venta',
        text: 'Armá el ticket, elegí cómo te pagan y confirmá. La venta queda registrada y el stock se actualiza.',
        to: '/sales',
      },
      {
        title: 'Caja',
        text: 'Anotá ingresos y egresos del día y cerrá la caja cuando termines. Así sabés qué plata hay.',
        to: '/caja',
      },
      {
        title: 'Stock y clientes',
        text: 'En Stock ves qué queda. En Clientes guardás a quién le vendés para repetir y consultar después.',
        to: '/stock',
      },
      {
        title: 'Historial',
        text: 'En el menú, Historial agrupa las ventas, la caja y los presupuestos anteriores. Tocá Historial y elegí el que necesites.',
        to: '/sales-list',
      },
    ];

    if (limits.presupuestos) {
      list.splice(4, 0, {
        title: 'Presupuesto',
        text: 'Armá un presupuesto, mandalo al cliente y después convertilo en venta si lo acepta.',
        to: '/presupuesto',
      });
    }

    if (isBrandAdmin) {
      list.push({
        title: 'Panel admin',
        text: 'Ahí configurás usuarios, sucursales, formas de pago y Mi marca: logo, datos del negocio y avisos.',
        to: '/app',
      });
    }

    list.push({
      title: 'Listo para empezar',
      text: 'Usá el menú Más en el celular, o el panel de la izquierda en la computadora. Si querés ver esto de nuevo, está en Perfil.',
      to: '/app',
    });

    return list;
  }, [isBrandAdmin, limits.presupuestos]);

  useEffect(() => {
    function maybeOpen() {
      if (!user || !profile) return;
      if (isSuperAdminRole(profile.role)) return;
      const replay = hasTourReplay(user.uid);
      if (!replay && !isNewAccount(profile.createdAt, user.metadata.creationTime)) return;
      if (!replay && hasSeenTour(user.uid)) {
        setOpen(false);
        return;
      }
      setIndex(0);
      setOpen(true);
    }

    maybeOpen();
    window.addEventListener(TOUR_EVENT, maybeOpen);
    return () => window.removeEventListener(TOUR_EVENT, maybeOpen);
  }, [profile, user]);

  useEffect(() => {
    if (!open) return;
    const step = steps[index];
    if (step?.to) navigate(step.to);
  }, [index, navigate, open, steps]);

  if (!open || !user) return null;

  const step = steps[index];
  const last = index >= steps.length - 1;

  function finish() {
    if (user) markTourSeen(user.uid);
    clearTourReplay();
    setOpen(false);
    navigate('/app');
  }

  return (
    <div className="tour-overlay" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className="tour-card">
        <p className="tour-progress">
          {index + 1} / {steps.length}
        </p>
        <h2 id="tour-title">{step.title}</h2>
        <p>{step.text}</p>
        <div className="tour-actions">
          <button type="button" className="btn btn-ghost" onClick={finish}>
            Saltar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (last) finish();
              else setIndex((n) => n + 1);
            }}
          >
            {last ? 'Empezar' : 'Siguiente'}
          </button>
        </div>
      </div>
    </div>
  );
}
