/**
 * Arma CSV de productos (tipos de entrada) y clientes
 * a partir de los exports de fiestas Sismo.
 *
 * Uso:
 *   node scripts/build-sismo-import.mjs "ruta/fiesta1.xls" "Fiesta Octubre" "ruta/fiesta2.xls" "Fiesta Diciembre"
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'imports');

const args = process.argv.slice(2);
const pairs = [];
if (args.length >= 4) {
  for (let i = 0; i < args.length; i += 2) {
    pairs.push({ file: args[i], party: args[i + 1] });
  }
} else {
  pairs.push(
    {
      file: 'c:/Users/Felipe/Downloads/sismo-datos-19-12-2026 (1).xls',
      party: 'Fiesta Octubre',
    },
    {
      file: 'c:/Users/Felipe/Downloads/sismo-datos-19-12-2026.xls',
      party: 'Fiesta Diciembre',
    }
  );
}

function median(nums) {
  const sorted = [...nums].filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function unitPrice(cobrado, personas) {
  const p = Number(personas) || 1;
  const c = Number(cobrado) || 0;
  if (p <= 0) return Math.round(c);
  return Math.round(c / p);
}

function esc(s) {
  return `"${String(s).replace(/"/g, '""')}"`;
}

function phoneKey(phone) {
  return String(phone || '').replace(/\D/g, '');
}

/** Normaliza el tipo de entrada a un producto limpio (o null si se descarta). */
function normalizeTicket(raw) {
  let n = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/·/g, '·');
  if (!n) return null;

  const lower = n.toLowerCase();
  if (lower === 'free' || lower.includes('cortesia') || lower.includes('cortesía')) return null;
  if (/^\d+\s*x\s*\d+/.test(lower)) return null;

  // "Pack 6 Entradas · Entrada General" → Pack x6
  const packEntradas = n.match(/pack\s*(\d+)\s*entradas/i);
  if (packEntradas) return `Pack x${packEntradas[1]}`;

  const packX = n.match(/pack\s*x\s*(\d+)/i);
  if (packX) return `Pack x${packX[1]}`;

  if (/vip\s*individual/i.test(n)) return 'VIP Individual';
  if (/entrada\s*amigos/i.test(n)) return 'Entrada amigos';
  if (/entrada\s*general/i.test(n) && !/pack/i.test(n)) return 'Entrada general';
  if (/^entrada\s*general$/i.test(n)) return 'Entrada general';

  // "ENTRADA GENERAL 30K" etc.
  if (/entrada\s*general/i.test(n)) return 'Entrada general';

  return null;
}

const products = [];
const customersByKey = new Map();

for (const { file, party } of pairs) {
  if (!fs.existsSync(file)) {
    console.error('No existe:', file);
    process.exit(1);
  }
  const wb = XLSX.readFile(file);
  const ventas = XLSX.utils.sheet_to_json(wb.Sheets.Ventas || {}, { defval: '' });
  const clientes = XLSX.utils.sheet_to_json(wb.Sheets.Clientes || {}, { defval: '' });
  const mesas = XLSX.utils.sheet_to_json(wb.Sheets.Mesas || {}, { defval: '' });

  /** @type {Map<string, number[]>} */
  const priceBuckets = new Map();

  function addTicket(entradaRaw, cobrado, personas) {
    const name = normalizeTicket(entradaRaw);
    if (!name) return;
    if (!priceBuckets.has(name)) priceBuckets.set(name, []);
    const unit = unitPrice(cobrado, personas);
    if (unit > 0) priceBuckets.get(name).push(unit);
  }

  for (const v of ventas) {
    addTicket(v.Entrada, v.Cobrado, v.Personas);
  }

  for (const [name, prices] of priceBuckets) {
    products.push({
      nombre: name,
      categoria: party,
      precio: median(prices),
      stock: 999,
    });
  }

  // Una mesa genérica por fiesta si hubo mesas cobradas
  const mesaPrices = mesas
    .map((m) => Number(m['Precio mesa'] ?? m.Total) || 0)
    .filter((p) => p > 0);
  if (mesaPrices.length > 0) {
    products.push({
      nombre: 'Mesa VIP',
      categoria: party,
      precio: median(mesaPrices),
      stock: 50,
    });
  }

  for (const c of clientes) {
    const name = String(c.Nombre || '').trim();
    const email = String(c.Email || '')
      .trim()
      .toLowerCase();
    const phone = String(c.Telefono || '').trim();
    if (!name && !email && !phone) continue;
    // saltar filas basura tipo "venta puerta" sin teléfono útil opcionales
    const key = email || phoneKey(phone) || `name:${name.toLowerCase()}`;
    const prev = customersByKey.get(key);
    if (!prev) {
      customersByKey.set(key, {
        nombre: name || email.split('@')[0] || phone,
        email,
        telefono: phone,
      });
    } else {
      if ((!prev.nombre || prev.nombre.includes('@')) && name) prev.nombre = name;
      if (!prev.email && email) prev.email = email;
      if (!prev.telefono && phone) prev.telefono = phone;
    }
  }
}

// Orden estable
products.sort(
  (a, b) => a.categoria.localeCompare(b.categoria, 'es') || a.nombre.localeCompare(b.nombre, 'es')
);

fs.mkdirSync(outDir, { recursive: true });

const prodCsv = [
  'nombre,categoria,precio,stock',
  ...products.map((p) => [esc(p.nombre), esc(p.categoria), p.precio, p.stock].join(',')),
].join('\n');

const customers = [...customersByKey.values()].sort((a, b) =>
  a.nombre.localeCompare(b.nombre, 'es')
);
const custCsv = [
  'nombre,email,telefono',
  ...customers.map((c) => [esc(c.nombre), esc(c.email), esc(c.telefono)].join(',')),
].join('\n');

const prodPath = path.join(outDir, 'sismo-productos.csv');
const custPath = path.join(outDir, 'sismo-clientes.csv');
fs.writeFileSync(prodPath, `\uFEFF${prodCsv}`);
fs.writeFileSync(custPath, `\uFEFF${custCsv}`);
fs.writeFileSync(
  path.join(outDir, 'sismo-import-meta.json'),
  JSON.stringify(
    {
      parties: pairs.map((p) => p.party),
      products: products.length,
      customers: customers.length,
      productsDetail: products,
    },
    null,
    2
  )
);

console.log('Productos:', products.length);
for (const p of products) {
  console.log(`  [${p.categoria}] ${p.nombre} · $${p.precio}`);
}
console.log('Clientes únicos:', customers.length);
console.log('CSV productos:', prodPath);
console.log('CSV clientes:', custPath);
