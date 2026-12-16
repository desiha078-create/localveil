export interface RegexMatch {
  value: string;
  index: number;
}

/**
 * Finds all non-empty matches without mutating the caller's RegExp.
 * Sticky matching is deliberately ignored so a policy rule behaves like a
 * normal global search regardless of how it was authored.
 */
export function findGlobalMatches(text: string, pattern: RegExp): RegexMatch[] {
  const flags = `${pattern.flags.replace(/[gy]/g, '')}g`;
  const clone = new RegExp(pattern.source, flags);
  const matches: RegexMatch[] = [];

  for (const match of text.matchAll(clone)) {
    if (match.index !== undefined && match[0].length > 0) {
      matches.push({ value: match[0], index: match.index });
    }
  }

  return matches;
}
