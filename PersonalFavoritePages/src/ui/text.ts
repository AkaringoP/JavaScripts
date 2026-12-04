// Counted nouns (phase 2, T2.4 #7).

/**
 * @param n
 * @param noun Singular.
 * @return e.g. "1 wiki page", "2 wiki pages", "10,000 saved pages" (the
 *     digits grouped as in English, as the rest of the text is).
 */
export function countOf(n: number, noun: string): string {
  return `${n.toLocaleString('en')} ${n === 1 ? noun : `${noun}s`}`;
}
