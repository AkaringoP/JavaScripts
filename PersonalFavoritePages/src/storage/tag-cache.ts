// Tag memo flags (A2.3): what Danbooru said about artists and tags,
// cached per account in a row of the settings store
// (`tagCache:<userId>`), like the alias check's time: it never mixes with
// the settings and never travels in an export or a Sync.
import {
  ENTRY_LIMIT,
  STORE_SETTINGS,
  TAG_CACHE_KEY,
  TAG_CACHE_MAX,
  TAG_CACHE_MISS_TTL_MS,
  TAG_CACHE_TTL_MS,
  TAG_CATEGORY,
} from '../config';
import {isPlainObject} from '../model/json';
import type {UserId} from '../model/user';
import {requestToPromise, withStore} from './db';

/** What is known, and still fresh. */
export interface TagCache {
  /** Artist id → name (the tag the artist page is about). */
  artists: Map<number, string>;
  /**
   * Artists Danbooru gave no name for lately (gone, or hidden from the
   * account): not asked about again until TAG_CACHE_MISS_TTL_MS passes.
   */
  unnamedArtists: Set<number>;
  /** Tag name → category (TAG_CATEGORY). */
  categories: Map<string, number>;
}

/** New answers to keep. */
export interface TagCacheUpdate {
  artists?: ReadonlyMap<number, string>;
  /** Artists asked about that Danbooru gave no name for. */
  unnamedArtists?: readonly number[];
  categories?: ReadonlyMap<string, number>;
}

/** As stored: `[key, value, time]`, the most recent last. */
type Entries<K, V> = Array<[K, V, number]>;

interface StoredCache {
  artists: Entries<number, string>;
  categories: Entries<string, number>;
}

const CATEGORIES = new Set<number>(Object.values(TAG_CATEGORY));

const isArtistId = (id: unknown): id is number =>
  Number.isSafeInteger(id) && (id as number) > 0;
/** A name, or '' for an artist Danbooru gave no name for. */
const isArtistName = (name: unknown): name is string =>
  typeof name === 'string';
const isTagName = (tag: unknown): tag is string =>
  typeof tag === 'string' && tag.length > 0;
const isCategory = (category: unknown): category is number =>
  CATEGORIES.has(category as number);

/**
 * A stored list's well-formed entries, at most `max`, the most recent
 * last. Damage is dropped, so it cannot break the flags.
 * @param raw
 * @param validKey
 * @param validValue
 * @param max
 */
function readEntries<K, V>(
  raw: unknown,
  validKey: (key: unknown) => key is K,
  validValue: (value: unknown) => value is V,
  max: number,
): Entries<K, V> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (entry): entry is [K, V, number] =>
        Array.isArray(entry) &&
        entry.length === 3 &&
        validKey(entry[0]) &&
        validValue(entry[1]) &&
        Number.isFinite(entry[2]),
    )
    .slice(-max);
}

/**
 * @param value A settings row's value.
 * @return Its lists, well-formed entries only.
 */
function readStored(value: unknown): StoredCache {
  const row = isPlainObject(value) ? value : {};
  return {
    artists: readEntries(row.artists, isArtistId, isArtistName, ENTRY_LIMIT),
    categories: readEntries(
      row.categories,
      isTagName,
      isCategory,
      TAG_CACHE_MAX,
    ),
  };
}

/**
 * @param entries
 * @param now
 * @param ttl How long an entry stays fresh, by its value.
 * @return The entries still fresh at `now`. A time ahead of now (a clock
 *     set back since) is not fresh.
 */
function fresh<K, V>(
  entries: Entries<K, V>,
  now: number,
  ttl: (value: V) => number = () => TAG_CACHE_TTL_MS,
): Map<K, V> {
  return new Map(
    entries
      .filter(([, value, at]) => at <= now && now - at < ttl(value))
      .map(([key, value]): [K, V] => [key, value]),
  );
}

/**
 * @param entries Stored, the most recent last.
 * @param update New answers, at `now`.
 * @param now
 * @param max
 * @return The list with the answers last, older copies of their keys
 *     dropped, and only the `max` most recent kept.
 */
function merged<K, V>(
  entries: Entries<K, V>,
  update: ReadonlyMap<K, V> | undefined,
  now: number,
  max: number,
): Entries<K, V> {
  if (!update || !update.size) return entries;
  return [
    ...entries.filter(([key]) => !update.has(key)),
    ...[...update].map(([key, value]): [K, V, number] => [key, value, now]),
  ].slice(-max);
}

/**
 * @param userId
 * @param now
 * @return The account's cached answers younger than TAG_CACHE_TTL_MS.
 */
export async function readTagCache(
  userId: UserId,
  now: number,
): Promise<TagCache> {
  const row = await withStore(STORE_SETTINGS, 'readonly', store =>
    requestToPromise(store.get(`${TAG_CACHE_KEY}:${userId}`)),
  );
  const stored = readStored(row ? row.value : null);
  const artists = fresh(stored.artists, now, name =>
    name ? TAG_CACHE_TTL_MS : TAG_CACHE_MISS_TTL_MS,
  );
  return {
    artists: new Map([...artists].filter(([, name]) => name)),
    unnamedArtists: new Set(
      [...artists].filter(([, name]) => !name).map(([id]) => id),
    ),
    categories: fresh(stored.categories, now),
  };
}

/**
 * Adds answers to the account's cache in one transaction, so two tabs
 * writing at once both keep theirs.
 * @param userId
 * @param update
 * @param now
 */
export async function writeTagCache(
  userId: UserId,
  update: TagCacheUpdate,
  now: number,
): Promise<void> {
  const key = `${TAG_CACHE_KEY}:${userId}`;
  await withStore(STORE_SETTINGS, 'readwrite', async store => {
    const row = await requestToPromise(store.get(key));
    const stored = readStored(row ? row.value : null);
    const artists = new Map([
      ...(update.unnamedArtists ?? []).map((id): [number, string] => [id, '']),
      ...(update.artists ?? []),
    ]);
    const value: StoredCache = {
      artists: merged(stored.artists, artists, now, ENTRY_LIMIT),
      categories: merged(
        stored.categories,
        update.categories,
        now,
        TAG_CACHE_MAX,
      ),
    };
    await requestToPromise(store.put({key, value}));
  });
}
