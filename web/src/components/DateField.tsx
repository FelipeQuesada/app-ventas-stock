import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { es } from 'date-fns/locale';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { placePopover } from '../lib/placePopover';

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function toIso(date: Date) {
  return format(date, 'yyyy-MM-dd');
}

function parseValue(value: string): Date {
  if (!value) return new Date();
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

interface DateFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}

export function DateField({ label, value, onChange, required }: DateFieldProps) {
  const selected = useMemo(() => parseValue(value), [value]);
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(selected));
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setVisibleMonth(startOfMonth(selected));

    function place() {
      if (!rootRef.current) return;
      setPopoverStyle({
        position: 'fixed',
        zIndex: 120,
        ...placePopover(rootRef.current, { minWidth: 300, estimatedHeight: 380 }),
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
  }, [open, selected]);

  const calendarDays = useMemo(() => {
    const gridStart = startOfWeek(startOfMonth(visibleMonth), { weekStartsOn: 1 });
    const gridEnd = endOfWeek(endOfMonth(visibleMonth), { weekStartsOn: 1 });
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [visibleMonth]);

  const displayValue = value
    ? format(selected, "d 'de' MMMM yyyy", { locale: es })
    : 'Elegí una fecha';

  function pickDay(day: Date) {
    onChange(toIso(day));
    setOpen(false);
  }

  return (
    <div className="field date-field" ref={rootRef}>
      <label>{label}</label>
      <button
        type="button"
        className={`date-field-trigger${open ? ' is-open' : ''}`}
        onClick={() => {
          if (!open && rootRef.current) {
            setPopoverStyle({
              position: 'fixed',
              zIndex: 120,
              ...placePopover(rootRef.current, { minWidth: 300, estimatedHeight: 380 }),
            });
          }
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
      >
        <span className="date-field-trigger-icon">
          <Calendar size={18} />
        </span>
        <span className="date-field-trigger-value">{displayValue}</span>
      </button>
      {required ? (
        <input
          className="select-field-validator"
          tabIndex={-1}
          required
          value={value}
          onChange={() => undefined}
          aria-hidden
        />
      ) : null}

      {open
        ? createPortal(
            <div
              ref={popoverRef}
              className="date-popover"
              role="dialog"
              aria-label={label}
              style={popoverStyle}
            >
              <div className="period-month-header">
                <span className="period-month-title">
                  {format(visibleMonth, 'MMMM yyyy', { locale: es })}
                </span>
                <div className="period-month-nav">
                  <button
                    type="button"
                    className="period-nav-btn"
                    onClick={() => setVisibleMonth((month) => subMonths(month, 1))}
                    aria-label="Mes anterior"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    className="period-nav-btn"
                    onClick={() => setVisibleMonth((month) => addMonths(month, 1))}
                    aria-label="Mes siguiente"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>

              <div className="period-weekdays">
                {WEEKDAYS.map((day) => (
                  <span key={day}>{day}</span>
                ))}
              </div>

              <div className="period-days">
                {calendarDays.map((day) => {
                  const inMonth = isSameMonth(day, visibleMonth);
                  const isSelected = Boolean(value) && isSameDay(day, selected);
                  const isToday = isSameDay(day, new Date());
                  return (
                    <button
                      key={day.toISOString()}
                      type="button"
                      className="period-day"
                      onClick={() => pickDay(day)}
                    >
                      <span
                        className={[
                          'period-day-inner',
                          isSelected ? 'edge' : '',
                          !inMonth ? 'outside' : '',
                          !isSelected && isToday ? 'date-field-today' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {format(day, 'd')}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="date-field-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    onChange(toIso(new Date()));
                    setOpen(false);
                  }}
                >
                  Hoy
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>
                  Listo
                </button>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
