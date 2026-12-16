export interface XmlTextElement {
  readonly index: number;
  readonly start: number;
  readonly end: number;
  readonly openTag: string;
  readonly rawText: string;
  readonly text: string;
}

function escapeTagName(tagName: string): string {
  return tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Decodes the five XML entities and numeric character references found in
 * OOXML text nodes. Unknown entities are preserved unchanged.
 */
export function decodeXmlText(value: string): string {
  return value.replace(
    /&(#x[0-9A-Fa-f]+|#\d+|amp|lt|gt|quot|apos);/g,
    (entity, body: string) => {
      switch (body) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default:
          break;
      }

      if (body.startsWith('#x')) {
        const codePoint = Number.parseInt(body.slice(2), 16);
        if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
          return String.fromCodePoint(codePoint);
        }
        return entity;
      }
      if (body.startsWith('#')) {
        const codePoint = Number.parseInt(body.slice(1), 10);
        if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
          return String.fromCodePoint(codePoint);
        }
        return entity;
      }
      return entity;
    },
  );
}

/**
 * Escapes text for element content. Quotes are valid literal characters inside
 * element text and are intentionally left untouched.
 */
export function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function withPreserveSpace(openTag: string, text: string): string {
  if (!/^\s|\s$/.test(text)) {
    return openTag;
  }

  const existing = /xml:space\s*=\s*(?:"[^"]*"|'[^']*')/;
  if (existing.test(openTag)) {
    return openTag.replace(existing, 'xml:space="preserve"');
  }
  return `${openTag.slice(0, -1)} xml:space="preserve">`;
}

/**
 * Serializes a paired XML text element, adding `xml:space="preserve"` when the
 * text starts or ends with whitespace.
 */
export function serializeXmlTextElement(
  tagName: string,
  openTag: string,
  text: string,
): string {
  return `${withPreserveSpace(openTag, text)}${escapeXmlText(text)}</${tagName}>`;
}

/**
 * Finds paired XML text elements such as `<w:t>...</w:t>` or `<t>...</t>`.
 * Self-closing elements are ignored because they carry no text.
 */
export function findXmlTextElements(
  xml: string,
  tagName: string,
): XmlTextElement[] {
  const tag = escapeTagName(tagName);
  const pattern = new RegExp(
    `<${tag}(\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`,
    'g',
  );
  const elements: XmlTextElement[] = [];

  for (const match of xml.matchAll(pattern)) {
    if (match.index === undefined) {
      continue;
    }
    const attributes = match[1] ?? '';
    const rawText = match[2] ?? '';
    const openTag = `<${tagName}${attributes}>`;
    elements.push({
      index: elements.length,
      start: match.index,
      end: match.index + match[0].length,
      openTag,
      rawText,
      text: decodeXmlText(rawText),
    });
  }

  return elements;
}

/**
 * Rewrites selected text elements while leaving every other byte of XML
 * untouched. Transformations are spliced from the end so earlier offsets stay
 * valid.
 */
export function rewriteXmlTextElements(
  xml: string,
  tagName: string,
  transform: (text: string, element: XmlTextElement) => string,
): { xml: string; changed: number } {
  const elements = findXmlTextElements(xml, tagName);
  const replacements: Array<{ element: XmlTextElement; text: string }> = [];

  // Call the transform in document order so vault placeholders are assigned
  // deterministically from the start of the document.
  for (const element of elements) {
    const newText = transform(element.text, element);
    if (newText !== element.text) {
      replacements.push({ element, text: newText });
    }
  }

  let next = xml;
  for (let index = replacements.length - 1; index >= 0; index -= 1) {
    const replacement = replacements[index];
    if (replacement === undefined) {
      continue;
    }
    const { element, text } = replacement;
    next =
      next.slice(0, element.start) +
      serializeXmlTextElement(tagName, element.openTag, text) +
      next.slice(element.end);
  }

  return { xml: next, changed: replacements.length };
}

/**
 * Replaces the text of the first matching paired element, for example the
 * cached `<v>` value of an XLSX cell. Returns the input when no element exists.
 */
export function rewriteFirstXmlTextElement(
  xml: string,
  tagName: string,
  newText: string,
): string {
  const element = findXmlTextElements(xml, tagName)[0];
  if (element === undefined) {
    return xml;
  }
  return (
    xml.slice(0, element.start) +
    serializeXmlTextElement(tagName, element.openTag, newText) +
    xml.slice(element.end)
  );
}
