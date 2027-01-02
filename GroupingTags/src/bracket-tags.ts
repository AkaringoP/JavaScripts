/**
 * @fileoverview Danbooru's tags with a bracket in their name, such as
 * `00_qan[t]`. Typed in the tag box, they begin like a group.
 */
import {GM_getValue, GM_setValue} from '$';

const KEY = 'grouping_tags_bracket_tags';
/** A new one is rare: there are about fifteen in all. */
const KEPT_MS = 24 * 60 * 60 * 1000;
/** The most rows Danbooru gives on a page. */
const PAGE_LIMIT = 1000;
const TIMEOUT_MS = 8000;

interface Kept {
  at: number;
  /** The names, the one with the most posts first. */
  names: string[];
}

async function fetchNames(): Promise<string[]> {
  const params = new URLSearchParams({
    'search[name_matches]': '*[*',
    'search[hide_empty]': 'true',
    'search[order]': 'count',
    only: 'name',
    limit: String(PAGE_LIMIT),
  });
  const response = await fetch(`/tags.json?${params}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rows = (await response.json()) as {name: string}[];
  return rows.map(({name}) => name);
}

class BracketTags {
  private names: string[] | null = null;
  private asked: Promise<void> | null = null;

  /** Whether the tags are known, so that nothing has to be waited for. */
  get isLoaded(): boolean {
    return this.names !== null;
  }

  /** Learns the tags. Never fails: without an answer there are none. */
  load(): Promise<void> {
    this.asked ??= this.read().catch(error => {
      // Only the help is lost: what was typed stays a group.
      console.warn('GroupingTags: no tags with brackets', error);
      this.asked = null;
    });
    return this.asked;
  }

  private async read() {
    const kept = GM_getValue<Kept | null>(KEY, null);
    if (kept && Date.now() - kept.at < KEPT_MS) {
      this.names = kept.names;
      return;
    }
    this.names = await fetchNames();
    GM_setValue(KEY, {at: Date.now(), names: this.names});
  }

  /** The tags that begin with the text, the one with the most posts first. */
  startingWith(text: string): string[] {
    const start = text.toLowerCase();
    return (this.names ?? []).filter(name => name.startsWith(start));
  }
}

export const bracketTags = new BracketTags();
