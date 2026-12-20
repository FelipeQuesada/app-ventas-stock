import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { placePopover } from '../lib/placePopover';

export type SelectOption = {
  value: string;
  label: string;
};

type Props = {
  label?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
};

export function SelectField({
  label,
  value,
  options,
  onChange,
  placeholder = 'Seleccioná…',
  required,
  disabled,
  id,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;

    function place() {
      if (!rootRef.current) return;
      setMenuStyle({
        position: 'fixed',
        zIndex: 120,
        ...placePopover(rootRef.current, { estimatedHeight: 260 }),
      });
    }

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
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
  }, [open]);

  return (
    <div className={`field select-field${className ? ` ${className}` : ''}`} ref={rootRef}>
      {label ? <label htmlFor={id}>{label}</label> : null}
      <button
        id={id}
        type="button"
        className={`select-field-trigger${open ? ' is-open' : ''}${selected ? '' : ' is-placeholder'}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          if (!open && rootRef.current) {
            setMenuStyle({
              position: 'fixed',
              zIndex: 120,
              ...placePopover(rootRef.current, { estimatedHeight: 260 }),
            });
          }
          setOpen((prev) => !prev);
        }}
      >
        <span>{selected?.label || placeholder}</span>
        <ChevronDown size={18} />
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
            <ul id={listId} ref={menuRef} className="select-field-menu" role="listbox" style={menuStyle}>
              {options.length === 0 ? (
                <li className="select-field-empty">No hay opciones</li>
              ) : (
                options.map((option) => {
                  const isSelected = option.value === value;
                  return (
                    <li key={option.value || option.label} role="none">
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`select-field-option${isSelected ? ' is-selected' : ''}`}
                        onClick={() => {
                          onChange(option.value);
                          setOpen(false);
                        }}
                      >
                        <span>{option.label}</span>
                        {isSelected ? <Check size={16} /> : null}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>,
            document.body
          )
        : null}
    </div>
  );
}

export function optionsFromLabels(labels: string[]): SelectOption[] {
  return labels.map((label) => ({ value: label, label }));
}
