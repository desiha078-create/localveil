/**
 * The three policy-pack families LocalVeil ships for.
 */
export type PackKind = 'dev' | 'legal' | 'finance';

/**
 * Every sensitive-data class the redaction vault can hold.
 */
export type EntityCategory =
  | 'ORG'
  | 'PERSON'
  | 'GOV_ID'
  | 'ACCOUNT'
  | 'SECRET'
  | 'NET_ADDR'
  | 'AMOUNT';

export const ENTITY_CATEGORIES: readonly EntityCategory[] = Object.freeze([
  'ORG',
  'PERSON',
  'GOV_ID',
  'ACCOUNT',
  'SECRET',
  'NET_ADDR',
  'AMOUNT',
]);

/**
 * Number of redaction matches per category.
 */
export type EntityCounts = Partial<Record<EntityCategory, number>>;

/**
 * A non-overlapping redaction selected from the raw input text.
 * `start` is inclusive and `end` is exclusive, both relative to the raw text.
 */
export interface RedactionMatch {
  category: EntityCategory;
  original: string;
  start: number;
  end: number;
  placeholder: string;
}

/**
 * A single category matcher inside a policy pack.
 */
export interface PolicyRule {
  id: string;
  category: EntityCategory;
  pattern: RegExp;
  /**
   * Higher-priority rules claim their text before lower-priority rules when
   * matches overlap. Defaults to 0. This lets an explicit list of party names
   * win over a broader suffix-based organisation pattern.
   */
  priority?: number;
  description?: string;
}

/**
 * Category rules drive redaction; forbiddenLeakPatterns are extra high-risk
 * leak detectors enforced by the outbound gate.
 */
export interface PolicyPack {
  id: string;
  name: string;
  kind: PackKind;
  rules: PolicyRule[];
  forbiddenLeakPatterns: RegExp[];
  description?: string;
}
