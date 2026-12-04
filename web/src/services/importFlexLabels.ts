import {
  mergeFlexLabelsParseResults,
  parseFlexImportTexts,
  type FlexLabelsParseResult,
} from '@advance-coat/shared';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp)$/i;
const PDF_EXT = /\.pdf$/i;

async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
  return pdfjs;
}

export function isFlexImportPdf(file: File): boolean {
  return file.type === 'application/pdf' || PDF_EXT.test(file.name);
}

export function isFlexImportImage(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXT.test(file.name);
}

export function isFlexImportFile(file: File): boolean {
  return isFlexImportPdf(file) || isFlexImportImage(file);
}

export async function extractPdfPageTexts(file: File): Promise<string[]> {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  const texts: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const parts: string[] = [];
    let lastY: number | null = null;
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = 'transform' in item ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(lastY - y) > 2) {
        parts.push('\n');
      } else if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
        parts.push(' ');
      }
      parts.push(item.str);
      if (y !== null) lastY = y;
    }
    texts.push(parts.join('').replace(/[ \t]+\n/g, '\n').trim());
  }
  return texts;
}

let ocrWorkerPromise: Promise<import('tesseract.js').Worker> | null = null;

async function getOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      // spa + eng: mejor con fechas, CP y barrios argentinos
      const worker = await createWorker(['spa', 'eng']);
      return worker;
    })();
  }
  return ocrWorkerPromise;
}

export async function extractTextFromImage(file: File): Promise<string> {
  const worker = await getOcrWorker();
  const { data } = await worker.recognize(file);
  return (data.text || '').trim();
}

export async function parseFlexLabelsPdf(
  file: File,
  options?: { referenceYear?: number }
): Promise<FlexLabelsParseResult> {
  const pageTexts = await extractPdfPageTexts(file);
  if (pageTexts.length === 0) {
    throw new Error('El PDF no tiene páginas');
  }
  const result = parseFlexImportTexts(pageTexts, options);
  if (result.labels.every((l) => !l.rawLocality && !l.date)) {
    throw new Error(
      'No se detectaron etiquetas en el PDF. Probá con etiquetas Flex de Mercado Libre o fotos de etiquetas Advance.'
    );
  }
  return result;
}

export async function parseFlexLabelsImage(
  file: File,
  options?: { referenceYear?: number }
): Promise<FlexLabelsParseResult> {
  const text = await extractTextFromImage(file);
  if (!text) {
    throw new Error(`No se pudo leer texto en “${file.name}”. Probá con más luz / menos blur.`);
  }
  const result = parseFlexImportTexts([text], options);
  if (result.labels.every((l) => !l.rawLocality && !l.date)) {
    throw new Error(
      `No reconocimos una etiqueta en “${file.name}”. ¿Es una etiqueta Flex, Advance o remito de envío?`
    );
  }
  return result;
}

export async function parseFlexLabelsFile(
  file: File,
  options?: { referenceYear?: number }
): Promise<FlexLabelsParseResult> {
  if (isFlexImportPdf(file)) return parseFlexLabelsPdf(file, options);
  if (isFlexImportImage(file)) return parseFlexLabelsImage(file, options);
  throw new Error(`Formato no soportado: ${file.name}. Usá PDF, JPG o PNG.`);
}

/**
 * Varios PDF y/o imágenes a la vez. Une todas las etiquetas detectadas.
 */
export async function parseFlexLabelsFiles(
  files: File[],
  options?: {
    referenceYear?: number;
    onProgress?: (info: { index: number; total: number; fileName: string }) => void;
  }
): Promise<FlexLabelsParseResult & { fileNames: string[] }> {
  const list = files.filter(isFlexImportFile);
  if (list.length === 0) {
    throw new Error('Subí al menos un PDF o una imagen (JPG/PNG) de etiquetas.');
  }

  const results: FlexLabelsParseResult[] = [];
  const fileNames: string[] = [];
  const errors: string[] = [];

  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    options?.onProgress?.({ index: i + 1, total: list.length, fileName: file.name });
    try {
      results.push(await parseFlexLabelsFile(file, options));
      fileNames.push(file.name);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (results.length === 0) {
    throw new Error(errors[0] || 'No se pudo leer ningún archivo.');
  }

  const merged = mergeFlexLabelsParseResults(results);
  if (merged.labels.every((l) => !l.rawLocality && !l.date)) {
    throw new Error(
      errors[0] ||
        'No se detectaron etiquetas. Probá PDF de Mercado Libre Flex o fotos de etiquetas Advance / remitos.'
    );
  }

  return { ...merged, fileNames };
}
