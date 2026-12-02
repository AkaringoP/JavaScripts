// Tag memo flags (A2.3): what Danbooru said about artists and tags,
// cached per account in a row of the settings store
// (`tagCache:<userId>`), like the alias check's time: it never mixes with
// the settings and never travels in an export or a Sync.
import {
  STORE_SETTINGS,
  TAG_CACHE_KEY,
  TAG_CACHE_MAX,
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
  /** Tag name → category (TAG_CATEGORY). */
  categories: Map<string, number>;
}

/** New answers to keep. */
export interface TagCacheUpdate {
  artists?: ReadonlyMap<number, string>;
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
const isArtistName = (name: unknown): name is string =>
  typeof name === 'string' && name.length > 0;
const isTagName = (tag: unknown): tag is string =>
  typeof tag === 'string' && tag.length > 0;
const isCategory = (category: unknown): category is number =>
  CATEGORIES.has(category as number);

/**
 * A stored list's well-formed entries, at most TAG_CACHE_MAX, the most
 * recent last. Damage is dropped, so it cannot break the flags.
 * @param raw
 * @param validKey
 * @param validValue
 */
function readEntries<K, V>(
  raw: unknown,
  validKey: (key: unknown) => key is K,
  validValue: (value: unknown) => value is V,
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
    .slice(-TAG_CACHE_MAX);
}

/**
 * @param value A settings row's value.
 * @return Its lists, well-formed entries only.
 */
function readStored(value: unknown): StoredCache {
  const row = isPlainObject(value) ? value : {};
  return {
    artists: readEntries(row.artists, isArtistId, isArtistName),
    categories: readEntries(row.categories, isTagName, isCategory),
  };
}

/**
 * @param entries
 * @param now
 * @return The entries still fresh at `now`. A time ahead of now (a clock
 *     set back since) is not fresh.
 */
function fresh<K, V>(entries: Entries<K, V>, now: number): Map<K, V> {
  return new Map(
    entries
      .filter(([, , at]) => at <= now && now - at < TAG_CACHE_TTL_MS)
      .map(([key, value]): [K, V] => [key, value]),
  );
}

/**
 * @param entries Stored, the most recent last.
 * @param update New answers, at `now`.
 * @param now
 * @return The list with the answers last, older copies of their keys
 *     dropped, and only the TAG_CACHE_MAX most recent kept.
 */
function merged<K, V>(
  entries: Entries<K, V>,
  update: ReadonlyMap<K, V> | undefined,
  now: number,
): Entries<K, V> {
  if (!update || !update.size) return entries;
  return [
    ...entries.filter(([key]) => !update.has(key)),
    ...[...update].map(([key, value]): [K, V, number] => [key, value, now]),
  ].slice(-TAG_CACHE_MAX);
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
  return {
    artists: fresh(stored.artists, now),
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
    const value: StoredCache = {
      artists: merged(stored.artists, update.artists, now),
      categories: merged(stored.categories, update.categories, now),
    };
    await requestToPromise(store.put({key, value}));
  });
}
