// Counted nouns (phase 2, T2.4 #7).

/**
 * @param n
 * @param noun Singular.
 * @return e.g. "1 wiki page", "2 wiki pages".
 */
export function countOf(n: number, noun: string): string {
  return `${n} ${n === 1 ? noun : `${noun}s`}`;
}
