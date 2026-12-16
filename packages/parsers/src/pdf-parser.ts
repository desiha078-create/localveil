import {
  extractText,
  getDocumentProxy,
  resolvePDFJSImports,
} from 'unpdf';
import { resolvePDFJS } from 'unpdf/pdfjs';

let pdfJsReady: Promise<void> | undefined;

/**
 * Resolves unpdf's bundled serverless PDF.js build directly. This avoids a
 * runtime browser/worker script path, which would break the single-file esbuild
 * bundle used by the desktop application.
 */
async function ensurePdfJs(): Promise<void> {
  if (pdfJsReady === undefined) {
    pdfJsReady = resolvePDFJSImports(resolvePDFJS).catch((error: unknown) => {
      pdfJsReady = undefined;
      throw error;
    });
  }
  await pdfJsReady;
}

/**
 * Extracts plain text from a PDF. PDFs are read-only inputs for LocalVeil: the
 * original layout is never rebuilt, and callers receive text for redaction,
 * gating, AI review or local restoration.
 */
export async function extractPdfText(input: Uint8Array): Promise<string> {
  if (!(input instanceof Uint8Array)) {
    throw new TypeError('PDF input must be a Uint8Array');
  }
  if (input.byteLength === 0) {
    throw new TypeError('PDF input must not be empty');
  }

  await ensurePdfJs();
  // PDF.js may take ownership of the supplied bytes, so keep the caller's
  // buffer intact for auditing/hashing by handing it a private copy.
  const pdf = await getDocumentProxy(new Uint8Array(input), { verbosity: 0 });
  try {
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
