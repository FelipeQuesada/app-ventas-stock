import { useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import {
  importCustomers,
  parseCustomersWorkbook,
  readWorkbookFromFile,
} from '../services/importCustomers';

interface ImportCustomersModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export function ImportCustomersModal({ open, onClose, onImported }: ImportCustomersModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);

  if (!open) return null;

  async function processFile(file: File) {
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!extension || !['xlsx', 'xls', 'csv'].includes(extension)) {
      window.alert('Subí un archivo Excel (.xlsx, .xls) o CSV.');
      return;
    }

    setImporting(true);
    try {
      const workbook = await readWorkbookFromFile(file);
      const { rows, errors: parseErrors } = parseCustomersWorkbook(workbook);
      const result = await importCustomers(rows);
      const allErrors = [...parseErrors, ...result.errors];

      onImported();
      onClose();

      const lines = [
        `Clientes guardados / actualizados: ${result.createdOrUpdated}`,
        `Omitidos: ${result.skipped}`,
      ];
      if (allErrors.length > 0) {
        const preview = allErrors
          .slice(0, 5)
          .map((error) => `Fila ${error.row}: ${error.message}`)
          .join('\n');
        lines.push(`\n${allErrors.length} fila(s) con problemas:\n${preview}`);
      }
      window.alert(lines.join('\n'));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'No se pudo importar el archivo');
    } finally {
      setImporting(false);
      setDragging(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={importing ? undefined : onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            Importar clientes
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm"
            onClick={onClose}
            disabled={importing}
          >
            <X size={18} />
          </button>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Columnas: <strong>nombre</strong>, <strong>email</strong>, <strong>telefono</strong>. Si ya
          existe el mismo email o teléfono, se actualiza.
        </p>
        <div
          className={`import-dropzone ${dragging ? 'active' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!importing) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file && !importing) void processFile(file);
          }}
        >
          {importing ? (
            <p>Importando clientes…</p>
          ) : (
            <>
              <Upload size={36} />
              <strong>Arrastrá el Excel/CSV acá</strong>
              <span className="muted">.xlsx, .xls o .csv</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => inputRef.current?.click()}
              >
                Seleccionar archivo
              </button>
            </>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          hidden
          disabled={importing}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void processFile(file);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
}
