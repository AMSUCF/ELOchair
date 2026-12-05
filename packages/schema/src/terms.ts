/*
 * An open question's answer (spec 08, §1.3): terms that someone typed or took from the
 * suggestions, kept as one line of text with "; " between them. Zod-free: the server, the
 * form and the export read this one definition.
 *
 * A term is kept exactly as it was typed, trimmed and with runs of spaces made one. Two terms
 * are the same term when they differ only in case ("javascript", "JavaScript"): in one
 * answer the first one typed stands, and every count takes them for one.
 */

export const TERMS = {
  /** The most terms one answer holds. */
  max: 40,
  /** The most characters one term has. */
  length: 120,
  separator: "; ",
} as const;

/** What terms are compared by: their letters without regard to case, their spaces made one. */
export const termKey = (term: string): string =>
  term.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");

export const sameTerm = (a: string, b: string): boolean => termKey(a) === termKey(b);

/**
 * The terms of an answer, in the order they were given, each once (the first spelling of a
 * term stands). A ";" or a line break ends a term; an empty one is none.
 */
export function openTerms(text: string | null | undefined): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const part of (text ?? "").split(/[;\n\r]+/)) {
    const term = part.normalize("NFC").trim().replace(/\s+/g, " ");
    const key = termKey(term);
    if (term === "" || seen.has(key)) continue;
    seen.add(key);
    terms.push(term);
  }
  return terms;
}

/** Terms as an answer holds them. */
export const joinTerms = (terms: readonly string[]): string =>
  openTerms(terms.join(";")).join(TERMS.separator);

export type TermsProblem = "too_many_terms" | "term_too_long";

/** What is wrong with an answer of terms, if anything: too many, or one too long. */
export function termsProblem(text: string | null | undefined): TermsProblem | null {
  const terms = openTerms(text);
  if (terms.length > TERMS.max) return "too_many_terms";
  return terms.some((term) => term.length > TERMS.length) ? "term_too_long" : null;
}

/**
 * A typed term as the suggestions write it, where one of them is the same term; else as it
 * was typed. For the form: taking a suggestion, or typing one in another case, gives the
 * list's own spelling.
 */
export function asSuggested(term: string, suggestions: readonly string[]): string {
  const key = termKey(term);
  return suggestions.find((s) => termKey(s) === key) ?? term.trim().replace(/\s+/g, " ");
}
