import * as XLSX from 'xlsx';
import { saveCustomer } from './customers';

export interface ImportCustomerRow {
  name: string;
  email: string;
  phone: string;
}

export interface ImportCustomerResult {
  createdOrUpdated: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

type Field = keyof ImportCustomerRow;

const ALIASES: Record<string, Field> = {
  nombre: 'name',
  name: 'name',
  cliente: 'name',
  email: 'email',
  correo: 'email',
  mail: 'email',
  telefono: 'phone',
  teléfono: 'phone',
  phone: 'phone',
  celular: 'phone',
  whatsapp: 'phone',
};

function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function parseCustomersWorkbook(workbook: XLSX.WorkBook): {
  rows: ImportCustomerRow[];
  errors: Array<{ row: number; message: string }>;
} {
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const matrix = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  if (matrix.length === 0) {
    return { rows: [], errors: [{ row: 1, message: 'Archivo vacío' }] };
  }

  const header = (matrix[0] || []).map((h) => normalizeHeader(String(h ?? '')));
  const map: Record<number, Field> = {};
  header.forEach((h, i) => {
    const field = ALIASES[h];
    if (field) map[i] = field;
  });

  if (!Object.values(map).includes('name') && !Object.values(map).includes('email') && !Object.values(map).includes('phone')) {
    return {
      rows: [],
      errors: [{ row: 1, message: 'Faltan columnas nombre / email / telefono' }],
    };
  }

  const rows: ImportCustomerRow[] = [];
  const errors: Array<{ row: number; message: string }> = [];

  for (let r = 1; r < matrix.length; r++) {
    const line = matrix[r] || [];
    const draft: Partial<ImportCustomerRow> = { name: '', email: '', phone: '' };
    Object.entries(map).forEach(([idx, field]) => {
      draft[field] = String(line[Number(idx)] ?? '').trim();
    });
    const name = (draft.name || '').trim();
    const email = (draft.email || '').trim().toLowerCase();
    const phone = (draft.phone || '').trim();
    if (!name && !email && !phone) continue;
    if (!name && !email && !phone) {
      errors.push({ row: r + 1, message: 'Fila sin datos' });
      continue;
    }
    rows.push({
      name: name || email.split('@')[0] || phone,
      email,
      phone,
    });
  }

  return { rows, errors };
}

export async function readWorkbookFromFile(file: File): Promise<XLSX.WorkBook> {
  const buffer = await file.arrayBuffer();
  return XLSX.read(buffer, { type: 'array' });
}

export async function importCustomers(rows: ImportCustomerRow[]): Promise<ImportCustomerResult> {
  let createdOrUpdated = 0;
  let skipped = 0;
  const errors: ImportCustomerResult['errors'] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      const id = await saveCustomer({
        name: row.name,
        email: row.email,
        phone: row.phone,
        cuit: '',
      });
      if (!id) skipped += 1;
      else createdOrUpdated += 1;
    } catch (err) {
      errors.push({
        row: i + 2,
        message: err instanceof Error ? err.message : 'Error al guardar',
      });
    }
  }

  return { createdOrUpdated, skipped, errors };
}
