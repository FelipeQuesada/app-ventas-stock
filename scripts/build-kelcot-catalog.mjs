import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const sitemapPath =
  process.argv[2] ||
  path.join(
    process.env.USERPROFILE || '',
    '.cursor/projects/c-Users-Felipe-Desktop-app-ventas-stock/agent-tools/d60d93a8-627f-455f-b4d6-df9929dbe26d.txt'
  );

const CAT_LABELS = {
  'pisos-industriales-decorativos': 'Pisos industriales y decorativos',
  impermeabilizacion: 'Impermeabilización',
  'anticorrosivos-mantenimiento-industrial': 'Anticorrosivos y mantenimiento industrial',
  'alta-resistencia-quimica': 'Alta resistencia química',
  'adhesivos-morteros-estructurales': 'Adhesivos y morteros estructurales',
  'pinturas-arquitectura': 'Pinturas de arquitectura',
  'esmaltes-barnices': 'Esmaltes y barnices',
  'alta-temperatura': 'Recubrimientos de alta temperatura',
  'proteccion-fuego': 'Protección contra el fuego',
  'demarcacion-vial-deportiva': 'Demarcación vial y solados deportivos',
  'selladores-juntas-elasticas': 'Selladores y juntas elásticas',
  'documentacion-auxiliares': 'Documentación y auxiliares',
};

const SMALL = new Set(['de', 'la', 'el', 'en', 'y', 'a', 'al', 'un', 'una', 'del', 'los', 'las', 'para', 'con', 'sin', 'mm']);

function titleFromSlug(slug) {
  const m = slug.match(/^([a-z]{1,3})-(\d+[a-z]?)(?:-|$)(.*)$/i);
  let code = '';
  let rest = slug;
  if (m) {
    code = `${m[1]}-${m[2]}`.toUpperCase();
    rest = m[3] || '';
  }
  const words = rest
    .split('-')
    .filter(Boolean)
    .map((w) => {
      if (SMALL.has(w.toLowerCase())) return w.toLowerCase();
      if (/^\d/.test(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    });
  const desc = words.join(' ').replace(/\s+/g, ' ').trim();
  if (code && desc) return `KELCOT ${code} — ${desc}`;
  if (code) return `KELCOT ${code}`;
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function labelCategory(slug) {
  if (CAT_LABELS[slug]) return CAT_LABELS[slug];
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const xml = fs.readFileSync(sitemapPath, 'utf8');
const urls = [...xml.matchAll(/https:\/\/www\.kelcot\.com\.ar\/productos\/[^\s<]+/g)].map((m) =>
  m[0].replace(/\/$/, '')
);

const seen = new Set();
const products = [];

for (const url of urls) {
  const rel = url.replace('https://www.kelcot.com.ar/productos/', '');
  const segs = rel.split('/').filter(Boolean);
  if (segs.length < 2) continue;
  const [catSlug, prodSlug] = segs;
  const key = `${catSlug}/${prodSlug}`;
  if (seen.has(key)) continue;
  seen.add(key);
  products.push({
    name: titleFromSlug(prodSlug),
    category: labelCategory(catSlug),
    price: 0,
    stock: 0,
    url,
  });
}

products.sort((a, b) => a.category.localeCompare(b.category, 'es') || a.name.localeCompare(b.name, 'es'));

const byCat = {};
for (const p of products) byCat[p.category] = (byCat[p.category] || 0) + 1;

const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
const csv = [
  'nombre,categoria,precio,stock',
  ...products.map((p) => [esc(p.name), esc(p.category), p.price, p.stock].join(',')),
].join('\n');

const outJson = path.join(root, 'kelcot-productos.json');
const outCsv = path.join(root, 'kelcot-productos.csv');
fs.writeFileSync(outJson, JSON.stringify({ count: products.length, byCategory: byCat, products }, null, 2));
fs.writeFileSync(outCsv, `\uFEFF${csv}`);

console.log(`OK ${products.length} productos`);
console.log(JSON.stringify(byCat, null, 2));
console.log(`CSV: ${outCsv}`);
