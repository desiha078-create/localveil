export type TextDocumentFormat = 'log' | 'txt' | 'sql' | 'md';

export interface TextLineEndings {
  crlf: number;
  lf: number;
  cr: number;
}

export interface TextDocument {
  readonly kind: 'text';
  readonly format: TextDocumentFormat;
  /**
   * The decoded text with its original newline sequences preserved. A UTF-8
   * BOM, when present, is tracked separately in `hadBom`.
   */
  readonly text: string;
  readonly hadBom: boolean;
  readonly lineEndings: TextLineEndings;
}

export interface ParseTextOptions {
  /** Used to detect `.log`, `.txt`, `.sql` or `.md`; unknown extensions map to txt. */
  fileName?: string;
  format?: TextDocumentFormat;
}

const TEXT_FORMATS: ReadonlySet<string> = new Set([
  'log',
  'txt',
  'sql',
  'md',
]);

export function detectTextFormat(fileName?: string): TextDocumentFormat {
  if (typeof fileName !== 'string') {
    return 'txt';
  }
  const match = /\.([A-Za-z0-9]+)$/.exec(fileName.trim());
  const extension = match?.[1]?.toLowerCase();
  if (
    extension === 'log' ||
    extension === 'txt' ||
    extension === 'sql' ||
    extension === 'md'
  ) {
    return extension;
  }
  return 'txt';
}

function countLineEndings(text: string): TextLineEndings {
  let crlf = 0;
  let lf = 0;
  let cr = 0;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '\r') {
      if (text[index + 1] === '\n') {
        crlf += 1;
        index += 1;
      } else {
        cr += 1;
      }
    } else if (character === '\n') {
      lf += 1;
    }
  }

  return { crlf, lf, cr };
}

/**
 * Parses UTF-8 plain text without normalizing newlines or trimming content.
 */
export function parseText(
  input: string | Uint8Array,
  options: ParseTextOptions = {},
): TextDocument {
  let text: string;
  let hadBom = false;

  if (typeof input === 'string') {
    text = input;
  } else if (input instanceof Uint8Array) {
    text = Buffer.from(input.buffer, input.byteOffset, input.byteLength).toString(
      'utf8',
    );
  } else {
    throw new TypeError('parseText expects a string or Uint8Array');
  }

  if (text.startsWith('\uFEFF')) {
    hadBom = true;
    text = text.slice(1);
  }

  let format: TextDocumentFormat;
  if (options.format !== undefined) {
    if (!TEXT_FORMATS.has(options.format)) {
      throw new TypeError(`Unsupported text format: ${String(options.format)}`);
    }
    format = options.format;
  } else {
    format = detectTextFormat(options.fileName);
  }

  return Object.freeze({
    kind: 'text' as const,
    format,
    text,
    hadBom,
    lineEndings: Object.freeze(countLineEndings(text)),
  });
}

/**
 * Rebuilds UTF-8 bytes from a parsed text document, optionally replacing its
 * text (for example with redacted or rehydrated content). Original newline
 * sequences are preserved unless the replacement changes them.
 */
export function rebuildText(document: TextDocument, text?: string): Buffer {
  if (document.kind !== 'text') {
    throw new TypeError('rebuildText expects a TextDocument');
  }
  const content = text ?? document.text;
  if (typeof content !== 'string') {
    throw new TypeError('text must be a string');
  }
  return Buffer.from(`${document.hadBom ? '\uFEFF' : ''}${content}`, 'utf8');
}
