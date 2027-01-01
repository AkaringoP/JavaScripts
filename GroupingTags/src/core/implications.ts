/**
 * @fileoverview Danbooru's tag implications: a post with `black_jacket` gets
 * `jacket` too. Used to keep a tag and the tags it implies in one group.
 */

/** Names in one request, to keep its URL short enough. */
const CHUNK_SIZE = 100;

/** The most rows Danbooru gives on a page. */
const PAGE_LIMIT = 1000;

const TIMEOUT_MS = 8000;

/** What each tag implies directly. Has every name that was asked. */
export type DirectImplications = Map<string, string[]>;

/** Asks Danbooru what the tags imply directly. */
async function fetchDirect(names: string[]): Promise<DirectImplications> {
  const params = new URLSearchParams({
    'search[status]': 'active',
    only: 'antecedent_name,consequent_name',
    limit: String(PAGE_LIMIT),
  });
  for (const name of names) {
    params.append('search[antecedent_name_array][]', name);
  }
  const response = await fetch(`/tag_implications.json?${params}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rows = (await response.json()) as {
    antecedent_name: string;
    consequent_name: string;
  }[];
  const direct: DirectImplications = new Map(names.map(name => [name, []]));
  for (const row of rows) {
    direct.get(row.antecedent_name)?.push(row.consequent_name);
  }
  return direct;
}

/** The implications asked for on this page. Each tag is asked once. */
export class Implications {
  private direct: DirectImplications = new Map();
  private asked = new Map<string, Promise<void>>();

  constructor(private fetchNames = fetchDirect) {}

  /**
   * Learns what the tags imply, and what those imply in turn. Never fails: a
   * tag whose request failed stays unknown, and may be asked again.
   */
  async load(tags: Iterable<string>): Promise<void> {
    const seen = new Set<string>();
    let level = [...new Set(tags)];
    while (level.length > 0) {
      level.forEach(tag => seen.add(tag));
      this.ask(level.filter(tag => !this.asked.has(tag)));
      await Promise.all(level.map(tag => this.asked.get(tag)));
      const next = level.flatMap(tag => this.direct.get(tag) ?? []);
      level = [...new Set(next)].filter(tag => !seen.has(tag));
    }
  }

  private ask(names: string[]) {
    for (let i = 0; i < names.length; i += CHUNK_SIZE) {
      const chunk = names.slice(i, i + CHUNK_SIZE);
      const answer = this.fetchNames(chunk).then(
        direct => direct.forEach((to, from) => this.direct.set(from, to)),
        error => {
          // Only the help is lost: the tags that were named still move.
          console.warn('GroupingTags: no implications', error);
          chunk.forEach(name => this.asked.delete(name));
        },
      );
      chunk.forEach(name => this.asked.set(name, answer));
    }
  }

  /** Whether everything the tag implies is known. */
  knows(tag: string): boolean {
    return [tag, ...this.impliedBy(tag)].every(name => this.direct.has(name));
  }

  /** Every tag the tag implies, as far as it is known, the nearest first. */
  impliedBy(tag: string): string[] {
    const found = new Set([tag]);
    // A set goes on to what is added to it during the loop.
    for (const name of found) {
      this.direct.get(name)?.forEach(implied => found.add(implied));
    }
    found.delete(tag);
    return [...found];
  }
}

/** Puts the tag into the group, with what it implies of the post's tags. */
export function withImplied(
  group: readonly string[],
  tag: string,
  implied: readonly string[],
  postTags: {has(tag: string): boolean},
): string[] {
  const onPost = implied.filter(name => postTags.has(name));
  return [...new Set([...group, tag, ...onPost])];
}

/**
 * Takes the tag out of the group, with what it implies, unless another tag of
 * the group implies that too.
 */
export function withoutImplied(
  group: readonly string[],
  tag: string,
  impliedBy: (tag: string) => string[],
): string[] {
  const rest = group.filter(name => name !== tag);
  const implied = new Set(impliedBy(tag));
  const needed = new Set(
    rest.filter(name => !implied.has(name)).flatMap(impliedBy),
  );
  return rest.filter(name => !implied.has(name) || needed.has(name));
}

/** Shared by the tag box and the sidebar. */
export const implications = new Implications();
