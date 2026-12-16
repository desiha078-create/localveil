import JSZip from 'jszip';

import {
  createPlaceholderRegex,
  redactText,
  type PolicyPack,
  type RedactionMatch,
  type VaultStore,
} from '@localveil/core';

import {
  escapeXmlText,
  findXmlTextElements,
  rewriteXmlTextElements,
  type XmlTextElement,
} from './xml.js';

const DOCUMENT_PATH = 'word/document.xml';
const PARAGRAPH_END_PATTERN = /<\/w:p>/g;
const DOCUMENT_BODY_END = '</w:body>';

export const DOCX_REVIEW_HEADING = 'AI 审阅意见';

export interface DocxTextNode {
  index: number;
  text: string;
}

export interface ParsedDocx {
  kind: 'docx';
  /**
   * Text-node contents joined in document order, with a newline inserted at
   * each `</w:p>`. This is the text to show to a model or send to the gate.
   */
  text: string;
  textNodes: DocxTextNode[];
}

export interface DocxRedactionMatch extends RedactionMatch {
  /**
   * Index among the document's `<w:t>` elements that receives the complete
   * placeholder. `start`/`end` are offsets in the concatenated paragraph text.
   */
  nodeIndex: number;
  /** Index of the paragraph group within the document. */
  paragraphIndex: number;
}

export interface DocxRedactionResult {
  buffer: Buffer;
  safeText: string;
  matches: DocxRedactionMatch[];
  parsed: ParsedDocx;
}

export interface DocxRehydrationResult {
  buffer: Buffer;
  text: string;
  parsed: ParsedDocx;
  unresolvedPlaceholders: string[];
}

export interface DocxTextEdit {
  find: string;
  replace: string;
}

export interface DocxReviewCommentObject {
  text: string;
  author?: string;
}

export type DocxReviewComment = string | DocxReviewCommentObject;

interface ParagraphTextNode {
  element: XmlTextElement;
  start: number;
  end: number;
}

interface ParagraphTextGroup {
  paragraphIndex: number;
  nodes: ParagraphTextNode[];
  text: string;
}

interface NodeTextEdit {
  start: number;
  end: number;
  replacement: string;
}

function collectParagraphEnds(xml: string): number[] {
  const paragraphEnds: number[] = [];
  for (const match of xml.matchAll(PARAGRAPH_END_PATTERN)) {
    if (match.index !== undefined) {
      paragraphEnds.push(match.index);
    }
  }
  return paragraphEnds;
}

/**
 * Groups `<w:t>` nodes by their enclosing paragraph and records each node's
 * offset range in the concatenated paragraph text. Paragraph ends are enough
 * to group nodes because WordprocessingML paragraphs are not nested.
 */
function collectParagraphGroups(xml: string): ParagraphTextGroup[] {
  const elements = findXmlTextElements(xml, 'w:t');
  const paragraphEnds = collectParagraphEnds(xml);
  const groups = new Map<number, ParagraphTextGroup>();
  let paragraphIndex = 0;

  for (const element of elements) {
    while (
      paragraphIndex < paragraphEnds.length &&
      (paragraphEnds[paragraphIndex] ?? Number.POSITIVE_INFINITY) < element.start
    ) {
      paragraphIndex += 1;
    }
    let group = groups.get(paragraphIndex);
    if (group === undefined) {
      group = { paragraphIndex, nodes: [], text: '' };
      groups.set(paragraphIndex, group);
    }
    const start = group.text.length;
    group.nodes.push({ element, start, end: start + element.text.length });
    group.text += element.text;
  }

  return [...groups.values()];
}

/**
 * Applies paragraph-relative edits to the mapped `<w:t>` nodes. A replacement
 * that starts in one node is written completely into that node; any following
 * node characters covered by the same edit are removed (the node remains in
 * place so its run/style survives).
 */
function applyNodeEdits(
  group: ParagraphTextGroup,
  edits: readonly NodeTextEdit[],
): string[] {
  const results = group.nodes.map((node) => node.element.text);
  let editIndex = 0;

  for (let nodeIndex = 0; nodeIndex < group.nodes.length; nodeIndex += 1) {
    const node = group.nodes[nodeIndex];
    if (node === undefined) {
      continue;
    }
    let position = node.start;
    let output = '';

    while (position < node.end) {
      while (
        editIndex < edits.length &&
        (edits[editIndex]?.end ?? Number.POSITIVE_INFINITY) <= position
      ) {
        editIndex += 1;
      }
      const edit = edits[editIndex];
      if (edit === undefined || edit.start >= node.end) {
        output += group.text.slice(position, node.end);
        position = node.end;
        break;
      }
      if (edit.start > position) {
        const next = Math.min(edit.start, node.end);
        output += group.text.slice(position, next);
        position = next;
        continue;
      }

      // The edit starts at this point in the paragraph. The replacement belongs
      // to this (first hit) node only; later covered nodes contribute nothing.
      if (edit.start === position) {
        output += edit.replacement;
      }
      position = Math.min(edit.end, node.end);
      if (edit.end <= node.end) {
        editIndex += 1;
      }
    }

    results[nodeIndex] = output;
  }

  return results;
}

function firstHitNodeIndex(
  group: ParagraphTextGroup,
  start: number,
): number {
  for (const node of group.nodes) {
    if (start < node.end) {
      return node.element.index;
    }
  }
  return group.nodes[group.nodes.length - 1]?.element.index ?? 0;
}

function parseDocumentXml(xml: string): ParsedDocx {
  const elements = findXmlTextElements(xml, 'w:t');
  const paragraphEnds = collectParagraphEnds(xml);

  let text = '';
  let paragraphIndex = 0;
  for (const element of elements) {
    while (
      paragraphIndex < paragraphEnds.length &&
      (paragraphEnds[paragraphIndex] ?? Number.POSITIVE_INFINITY) < element.start
    ) {
      text += '\n';
      paragraphIndex += 1;
    }
    text += element.text;
  }
  while (paragraphIndex < paragraphEnds.length) {
    text += '\n';
    paragraphIndex += 1;
  }

  return {
    kind: 'docx',
    text,
    textNodes: elements.map((element) => ({
      index: element.index,
      text: element.text,
    })),
  };
}

async function loadDocument(input: Uint8Array): Promise<{
  zip: JSZip;
  xml: string;
}> {
  const zip = await JSZip.loadAsync(input);
  const file = zip.file(DOCUMENT_PATH);
  if (file === null) {
    throw new Error(`Invalid .docx package: missing ${DOCUMENT_PATH}`);
  }
  return { zip, xml: await file.async('string') };
}

async function generateDocx(zip: JSZip): Promise<Buffer> {
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
}

function collectUnresolvedPlaceholders(text: string): string[] {
  const unresolved = new Set<string>();
  for (const match of text.matchAll(createPlaceholderRegex())) {
    unresolved.add(match[0]);
  }
  return [...unresolved];
}

/**
 * Parses a .docx package without changing it. Only `word/document.xml` text
 * nodes are inspected; package parts, styles, paragraphs, runs and tables are
 * never rewritten here.
 */
export async function parseDocx(input: Uint8Array): Promise<ParsedDocx> {
  const { xml } = await loadDocument(input);
  return parseDocumentXml(xml);
}

/**
 * Redacts `word/document.xml` paragraph by paragraph. All `<w:t>` nodes in a
 * paragraph are concatenated for matching, so an entity split over several runs
 * is detected. Complete placeholders are written into the first hit node and
 * later covered node fragments are cleared, preserving every run, paragraph and
 * style element.
 */
export async function redactDocx(
  input: Uint8Array,
  pack: PolicyPack,
  vault: VaultStore,
  caseId: string,
): Promise<DocxRedactionResult> {
  const { zip, xml } = await loadDocument(input);
  const matches: DocxRedactionMatch[] = [];
  const newTextByElementIndex = new Map<number, string>();

  for (const group of collectParagraphGroups(xml)) {
    const result = redactText(group.text, pack, vault, caseId);
    if (result.matches.length === 0) {
      continue;
    }
    const edits: NodeTextEdit[] = [...result.matches]
      .sort((left, right) => left.start - right.start)
      .map((match) => ({
        start: match.start,
        end: match.end,
        replacement: match.placeholder,
      }));
    const updatedTexts = applyNodeEdits(group, edits);
    for (let nodeIndex = 0; nodeIndex < group.nodes.length; nodeIndex += 1) {
      const node = group.nodes[nodeIndex];
      const updated = updatedTexts[nodeIndex];
      if (node !== undefined && updated !== undefined && updated !== node.element.text) {
        newTextByElementIndex.set(node.element.index, updated);
      }
    }
    for (const match of result.matches) {
      matches.push({
        ...match,
        nodeIndex: firstHitNodeIndex(group, match.start),
        paragraphIndex: group.paragraphIndex,
      });
    }
  }

  const rewritten = rewriteXmlTextElements(xml, 'w:t', (text, element) =>
    newTextByElementIndex.get(element.index) ?? text,
  );

  let buffer: Buffer;
  if (rewritten.changed === 0) {
    buffer = Buffer.from(input);
  } else {
    zip.file(DOCUMENT_PATH, rewritten.xml);
    buffer = await generateDocx(zip);
  }

  const parsed = parseDocumentXml(rewritten.xml);
  return {
    buffer,
    safeText: parsed.text,
    matches,
    parsed,
  };
}

/**
 * Restores complete placeholders paragraph by paragraph, including placeholders
 * split across multiple `<w:t>` nodes. No non-text XML is changed, so the
 * restored body keeps the original fonts, paragraphs, tables and styles.
 */
export async function rehydrateDocx(
  input: Uint8Array,
  vault: VaultStore,
  caseId: string,
): Promise<DocxRehydrationResult> {
  const { zip, xml } = await loadDocument(input);
  const newTextByElementIndex = new Map<number, string>();

  for (const group of collectParagraphGroups(xml)) {
    const edits: NodeTextEdit[] = [];
    for (const match of group.text.matchAll(createPlaceholderRegex())) {
      const start = match.index;
      const token = match[0];
      if (start === undefined) {
        continue;
      }
      const original = vault.resolveToken(caseId, token);
      if (original === undefined) {
        continue;
      }
      edits.push({
        start,
        end: start + token.length,
        replacement: original,
      });
    }
    if (edits.length === 0) {
      continue;
    }
    const updatedTexts = applyNodeEdits(group, edits);
    for (let nodeIndex = 0; nodeIndex < group.nodes.length; nodeIndex += 1) {
      const node = group.nodes[nodeIndex];
      const updated = updatedTexts[nodeIndex];
      if (node !== undefined && updated !== undefined && updated !== node.element.text) {
        newTextByElementIndex.set(node.element.index, updated);
      }
    }
  }

  const rewritten = rewriteXmlTextElements(xml, 'w:t', (text, element) =>
    newTextByElementIndex.get(element.index) ?? text,
  );

  let buffer: Buffer;
  if (rewritten.changed === 0) {
    buffer = Buffer.from(input);
  } else {
    zip.file(DOCUMENT_PATH, rewritten.xml);
    buffer = await generateDocx(zip);
  }

  const parsed = parseDocumentXml(rewritten.xml);
  return {
    buffer,
    text: parsed.text,
    parsed,
    unresolvedPlaceholders: collectUnresolvedPlaceholders(parsed.text),
  };
}

/**
 * Applies literal find/replace edits inside each `<w:t>` node. This models an
 * AI editing non-sensitive wording while placeholders remain intact. Edits
 * that would span multiple runs are deliberately not merged.
 */
export async function applyDocxTextEdits(
  input: Uint8Array,
  edits: readonly DocxTextEdit[],
): Promise<Buffer> {
  if (!Array.isArray(edits)) {
    throw new TypeError('edits must be an array of { find, replace } objects');
  }
  for (const edit of edits) {
    if (typeof edit.find !== 'string' || edit.find.length === 0) {
      throw new TypeError('Each edit.find must be a non-empty string');
    }
    if (typeof edit.replace !== 'string') {
      throw new TypeError('Each edit.replace must be a string');
    }
  }
  if (edits.length === 0) {
    return Buffer.from(input);
  }

  const { zip, xml } = await loadDocument(input);
  const rewritten = rewriteXmlTextElements(xml, 'w:t', (text) => {
    let updated = text;
    for (const edit of edits) {
      updated = updated.split(edit.find).join(edit.replace);
    }
    return updated;
  });

  if (rewritten.changed === 0) {
    return Buffer.from(input);
  }
  zip.file(DOCUMENT_PATH, rewritten.xml);
  return generateDocx(zip);
}

function normalizeComments(
  comments: readonly DocxReviewComment[],
): Array<{ text: string; author?: string }> {
  if (!Array.isArray(comments)) {
    throw new TypeError('comments must be an array of strings or comment objects');
  }

  const normalized: Array<{ text: string; author?: string }> = [];
  for (const comment of comments) {
    if (typeof comment === 'string') {
      if (comment.trim().length > 0) {
        normalized.push({ text: comment });
      }
      continue;
    }
    if (
      comment !== null &&
      typeof comment === 'object' &&
      typeof comment.text === 'string'
    ) {
      if (comment.text.trim().length === 0) {
        continue;
      }
      if (comment.author !== undefined && typeof comment.author !== 'string') {
        throw new TypeError('Comment author must be a string when provided');
      }
      const author = comment.author?.trim();
      normalized.push({
        text: comment.text,
        ...(author ? { author } : {}),
      });
      continue;
    }
    throw new TypeError('Each comment must be a string or an object with text');
  }
  return normalized;
}

function findBodyInsertionPoint(xml: string): number {
  const bodyEnd = xml.lastIndexOf(DOCUMENT_BODY_END);
  if (bodyEnd === -1) {
    throw new Error('Invalid .docx document XML: missing </w:body>');
  }

  // A body-level <w:sectPr> must remain the last child of <w:body>, so insert
  // the appendix immediately before it when present.
  const beforeBodyEnd = xml.slice(0, bodyEnd);
  const sectionStart = beforeBodyEnd.lastIndexOf('<w:sectPr');
  if (sectionStart !== -1) {
    const openEnd = beforeBodyEnd.indexOf('>', sectionStart);
    if (openEnd !== -1) {
      if (beforeBodyEnd[openEnd - 1] === '/') {
        if (/^\s*$/.test(beforeBodyEnd.slice(openEnd + 1))) {
          return sectionStart;
        }
      } else {
        const close = beforeBodyEnd.indexOf('</w:sectPr>', sectionStart);
        if (
          close !== -1 &&
          /^\s*$/.test(beforeBodyEnd.slice(close + '</w:sectPr>'.length))
        ) {
          return sectionStart;
        }
      }
    }
  }
  return bodyEnd;
}

function buildReviewAppendix(
  comments: readonly { text: string; author?: string }[],
): string {
  const paragraphs: string[] = [
    '<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
    `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${escapeXmlText(DOCX_REVIEW_HEADING)}</w:t></w:r></w:p>`,
  ];

  comments.forEach((comment, index) => {
    const prefix = comment.author
      ? `${index + 1}. [${comment.author.replace(/\s+/g, ' ')}] `
      : `${index + 1}. `;
    const lines = comment.text.split(/\r\n|\r|\n/);
    const runParts = [
      `<w:t xml:space="preserve">${escapeXmlText(prefix + (lines[0] ?? ''))}</w:t>`,
    ];
    for (const line of lines.slice(1)) {
      runParts.push('<w:br/>', `<w:t xml:space="preserve">${escapeXmlText(line)}</w:t>`);
    }
    paragraphs.push(`<w:p><w:r>${runParts.join('')}</w:r></w:p>`);
  });

  return paragraphs.join('');
}

/**
 * Appends a page-broken review appendix containing the supplied comments to
 * the end of the document body. Original document content is untouched.
 * Callers should rehydrate comment text before passing it here.
 */
export async function appendDocxReviewComments(
  input: Uint8Array,
  comments: readonly DocxReviewComment[],
): Promise<Buffer> {
  const normalized = normalizeComments(comments);
  if (normalized.length === 0) {
    return Buffer.from(input);
  }

  const { zip, xml } = await loadDocument(input);
  const insertionPoint = findBodyInsertionPoint(xml);
  const appendix = buildReviewAppendix(normalized);
  const updatedXml =
    xml.slice(0, insertionPoint) +
    appendix +
    xml.slice(insertionPoint);

  zip.file(DOCUMENT_PATH, updatedXml);
  return generateDocx(zip);
}
