import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { format, setMonth, setYear, startOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { placePopover } from '../lib/placePopover';

const MONTHS = Array.from({ length: 12 }, (_, index) => index);

type Props = {
  value: Date;
  onChange: (value: Date) => void;
};

export function MonthField({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [visibleYear, setVisibleYear] = useState(value.getFullYear());
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setVisibleYear(value.getFullYear());

    function place() {
      if (!rootRef.current) return;
      setPopoverStyle({
        position: 'fixed',
        zIndex: 120,
        ...placePopover(rootRef.current, { minWidth: 280, estimatedHeight: 280 }),
      });
    }

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }

    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, value]);

  return (
    <div className="month-field" ref={rootRef}>
      <button
        type="button"
        className={`month-field-trigger${open ? ' is-open' : ''}`}
        onClick={() => {
          if (!open && rootRef.current) {
            setPopoverStyle({
              position: 'fixed',
              zIndex: 120,
              ...placePopover(rootRef.current, { minWidth: 280, estimatedHeight: 280 }),
            });
          }
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        aria-label="Elegir mes"
      >
        <span className="flex-month-icon" aria-hidden>
          <Calendar size={16} />
        </span>
        <span>{format(value, 'MMMM yyyy', { locale: es })}</span>
      </button>
      {open
        ? createPortal(
            <div
              ref={popoverRef}
              className="date-popover month-popover"
              role="dialog"
              aria-label="Elegir mes"
              style={popoverStyle}
            >
              <div className="period-month-header">
                <span className="period-month-title">{visibleYear}</span>
                <div className="period-month-nav">
                  <button
                    type="button"
                    className="period-nav-btn"
                    onClick={() => setVisibleYear((year) => year - 1)}
                    aria-label="Año anterior"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    className="period-nav-btn"
                    onClick={() => setVisibleYear((year) => year + 1)}
                    aria-label="Año siguiente"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>
              <div className="month-grid">
                {MONTHS.map((monthIndex) => {
                  const selected =
                    value.getFullYear() === visibleYear && value.getMonth() === monthIndex;
                  const label = format(new Date(visibleYear, monthIndex, 1), 'MMM', { locale: es });
                  return (
                    <button
                      key={monthIndex}
                      type="button"
                      className={`month-grid-btn${selected ? ' is-selected' : ''}`}
                      onClick={() => {
                        onChange(startOfMonth(setMonth(setYear(value, visibleYear), monthIndex)));
                        setOpen(false);
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
