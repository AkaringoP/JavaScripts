// The page_state store (feature B): what the daily checks learned about
// each saved page, keyed by the page's id, the user's answer to an alias
// (B.5a), where watching it stands and whether a saved forum topic is
// unread (feature C; the time of that check is a settings row). A state
// follows its page: it goes when the record is deleted for good and when
// the page's address changes, since it described the old address. This
// device's own: never exported.
import {
  LOG_PREFIX,
  STORE_PAGE_STATE,
  STORE_PAGES,
  STORE_SETTINGS,
} from '../config';
import {isPlainObject} from '../model/json';
import {
  hasNewItems,
  isCheckDue,
  isSeenId,
  isWatchDue,
  readTargetState,
  readWatchState,
  readWikiAlias,
  sameFindings,
  showsNew,
  type PageState,
  type TargetState,
  type WatchState,
} from '../model/page-state';
import {isActive, isWatched, type PageRecord} from '../model/record';
import type {UserId} from '../model/user';
import {requestToPromise, withStore, withStores} from './db';

/** A saved page, at the address something was learned about. */
export interface Located {
  id: string;
  /** The address that was checked. */
  url: string;
}

/** What a daily check found for one saved page. */
export interface CheckResult extends Located {
  check: TargetState;
}

/** What the alias check found for one saved wiki page. */
export interface AliasResult extends Located {
  /** The tag its tag was aliased to, or null for none. */
  to: string | null;
}

/**
 * @param raw A stored row.
 * @param userId The account it must belong to.
 * @return The row's usable part, or null for another account's or a
 *     damaged one.
 */
function readPageState(raw: unknown, userId: UserId): PageState | null {
  if (!isPlainObject(raw) || typeof raw.id !== 'string') return null;
  if (raw.userId !== userId) return null;
  const state: PageState = {id: raw.id, userId};
  const check = readTargetState(raw.check);
  if (check) state.check = check;
  const alias = readWikiAlias(raw.alias);
  if (alias) state.alias = alias;
  const watch = readWatchState(raw.watch);
  if (watch) state.watch = watch;
  if (raw.unread === true) state.unread = true;
  return state;
}

/** @return The account's page states by page id. */
export async function listPageStates(
  userId: UserId,
): Promise<Map<string, PageState>> {
  const rows: unknown[] = await withStore(STORE_PAGE_STATE, 'readonly', store =>
    requestToPromise(store.index('by_user').getAll(userId)),
  );
  const states = rows
    .map(row => readPageState(row, userId))
    .filter((state): state is PageState => state !== null);
  return new Map(states.map(state => [state.id, state]));
}

/**
 * The settings row naming the account's pages whose state may show NEW
 * (`showsNew` for a watched page), so the navbar's dot, on every page,
 * reads those few rows rather than every page's state (final review R34:
 * 8,000 states took 220 ms on each page). Every page whose state shows
 * NEW is in it: what writes such a state notes it in the same
 * transaction (noteNewItems). It may hold more (a page removed since, a
 * watch turned off), which the dot passes over and drops.
 * @param userId
 */
function newItemsKey(userId: UserId): string {
  return `newItemIds:${userId}`;
}

/**
 * @param value The row's value.
 * @return Its ids, or null when it is not one (none yet: it is made the
 *     first time the dot is drawn).
 */
function readIds(value: unknown): string[] | null {
  return Array.isArray(value) && value.every(id => typeof id === 'string')
    ? value
    : null;
}

/** @return Whether a page's state shows NEW once the page is watched. */
function mayShowNew(state: PageState | null): boolean {
  return state !== null && showsNew({watch: true}, state);
}

/**
 * Keeps the account's list of pages that may show NEW in step with
 * states being written, inside the caller's transaction (the store must
 * come from it, opened 'readwrite'). Nothing while there is no list yet:
 * the dot makes it whole from every state.
 * @param settings The settings store.
 * @param userId
 * @param states The states just written, by page id.
 */
export async function noteNewItems(
  settings: IDBObjectStore,
  userId: UserId,
  states: ReadonlyMap<string, PageState>,
): Promise<void> {
  if (!states.size) return;
  const key = newItemsKey(userId);
  const row = await requestToPromise(settings.get(key));
  const before = readIds(row?.value);
  if (!before) return;
  const ids = new Set(before);
  for (const [id, state] of states) {
    if (mayShowNew(state)) ids.add(id);
    else ids.delete(id);
  }
  if (ids.size === before.length && before.every(id => ids.has(id))) return;
  await requestToPromise(settings.put({key, value: [...ids]}));
}

/**
 * The account's saved pages that show NEW (feature C, showsNew): what the
 * navbar's dot shows, from what is stored alone. Only the pages the list
 * of those that may (newItemsKey) names are read; the first time, every
 * state is, and the list is made. Names that no longer may are dropped.
 * @param userId
 * @return Their ids.
 */
export async function listNewItemPages(userId: UserId): Promise<string[]> {
  const read = await withStores(
    [STORE_PAGES, STORE_PAGE_STATE, STORE_SETTINGS],
    'readonly',
    async (pages, states, settings) => {
      const row = await requestToPromise(settings.get(newItemsKey(userId)));
      const ids = readIds(row?.value);
      return ids && (await newItemsAmong(pages, states, userId, ids));
    },
  );
  if (!read) return makeNewItemList(userId);
  if (read.dropped.length) {
    void dropNewItems(userId, read.dropped).catch(err =>
      console.warn(LOG_PREFIX, 'new items list not tidied', err),
    );
  }
  return read.fresh;
}

/**
 * @param pages The pages store, from the caller's transaction.
 * @param states The page_state store, from the same transaction.
 * @param userId
 * @param ids Pages that may show NEW.
 * @return Those that show NEW, and those whose state no longer may.
 */
async function newItemsAmong(
  pages: IDBObjectStore,
  states: IDBObjectStore,
  userId: UserId,
  ids: readonly string[],
): Promise<{fresh: string[]; dropped: string[]}> {
  const found = await Promise.all(
    ids.map(async id => {
      const state = readPageState(
        await requestToPromise(states.get(id)),
        userId,
      );
      if (!mayShowNew(state)) return {id, fresh: false, dropped: true};
      const record: PageRecord | undefined = await requestToPromise(
        pages.get(id),
      );
      const fresh =
        record !== undefined &&
        record.userId === userId &&
        isActive(record) &&
        showsNew(record, state!);
      return {id, fresh, dropped: false};
    }),
  );
  return {
    fresh: found.filter(item => item.fresh).map(item => item.id),
    dropped: found.filter(item => item.dropped).map(item => item.id),
  };
}

/**
 * Makes the account's list of pages that may show NEW from every state,
 * in one transaction with the states, so a state written meanwhile is
 * not missed.
 * @param userId
 * @return The pages that show NEW.
 */
function makeNewItemList(userId: UserId): Promise<string[]> {
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE, STORE_SETTINGS],
    'readwrite',
    async (pages, states, settings) => {
      const key = newItemsKey(userId);
      const made = readIds((await requestToPromise(settings.get(key)))?.value);
      const rows: unknown[] = await requestToPromise(
        states.index('by_user').getAll(userId),
      );
      const ids =
        made ??
        rows
          .map(row => readPageState(row, userId))
          .filter(mayShowNew)
          .map(state => state!.id);
      if (!made) await requestToPromise(settings.put({key, value: ids}));
      return (await newItemsAmong(pages, states, userId, ids)).fresh;
    },
  );
}

/**
 * Drops pages from the account's list of those that may show NEW, each
 * only if its state still may not.
 * @param userId
 * @param ids
 */
async function dropNewItems(
  userId: UserId,
  ids: readonly string[],
): Promise<void> {
  await withStores(
    [STORE_PAGE_STATE, STORE_SETTINGS],
    'readwrite',
    async (states, settings) => {
      const key = newItemsKey(userId);
      const before = readIds(
        (await requestToPromise(settings.get(key)))?.value,
      );
      if (!before) return;
      const gone = new Set<string>();
      await Promise.all(
        ids.map(async id => {
          const state = readPageState(
            await requestToPromise(states.get(id)),
            userId,
          );
          if (!mayShowNew(state)) gone.add(id);
        }),
      );
      if (!gone.size) return;
      await requestToPromise(
        settings.put({key, value: before.filter(id => !gone.has(id))}),
      );
    },
  );
}

/**
 * @param userId
 * @param id A page id.
 * @return The page's state, or null when it has none (or it is not the
 *     account's).
 */
export async function getPageState(
  userId: UserId,
  id: string,
): Promise<PageState | null> {
  const raw: unknown = await withStore(STORE_PAGE_STATE, 'readonly', store =>
    requestToPromise(store.get(id)),
  );
  return readPageState(raw, userId);
}

/**
 * Changes the states of saved pages, in one transaction with the pages
 * store. A page's state changes only while the page is still the
 * account's, not removed, and at the address that was looked at: an edit
 * or a removal made while Danbooru was being asked wins.
 * @param userId
 * @param items
 * @param change The new state, from the stored one (or an empty one)
 *     and the page, and whether what it says changed; null leaves it as
 *     it is.
 * @return The ids of pages whose state says something new.
 */
function changeStates<T extends Located>(
  userId: UserId,
  items: readonly T[],
  change: (
    before: PageState,
    item: T,
    record: PageRecord,
  ) => {after: PageState; changed: boolean} | null,
): Promise<string[]> {
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE, STORE_SETTINGS],
    'readwrite',
    async (pages, states, settings) => {
      const written = new Map<string, PageState>();
      const changed = await Promise.all(
        items.map(async item => {
          const record: PageRecord | undefined = await requestToPromise(
            pages.get(item.id),
          );
          if (
            !record ||
            record.userId !== userId ||
            !isActive(record) ||
            record.url !== item.url
          ) {
            return false;
          }
          const before = readPageState(
            await requestToPromise(states.get(item.id)),
            userId,
          ) || {id: item.id, userId};
          const next = change(before, item, record);
          if (!next) return false;
          await requestToPromise(states.put(next.after));
          written.set(item.id, next.after);
          return next.changed;
        }),
      );
      await noteNewItems(settings, userId, written);
      return items.filter((_, i) => changed[i]).map(item => item.id);
    },
  );
}

/**
 * Stores what a daily check found.
 * @param userId
 * @param results
 * @return The ids of pages whose findings changed.
 */
export function recordChecks(
  userId: UserId,
  results: readonly CheckResult[],
): Promise<string[]> {
  return changeStates(userId, results, (before, {check}) => ({
    after: {...before, check},
    changed: !sameFindings(before.check, check),
  }));
}

/**
 * Stores which saved wiki pages are about aliased tags. Keep holds while
 * the new tag stays the same; an alias that is gone goes, Keep with it.
 * @param userId
 * @param results
 * @return The ids of pages whose alias changed.
 */
export function recordAliases(
  userId: UserId,
  results: readonly AliasResult[],
): Promise<string[]> {
  return changeStates(userId, results, (before, {to}) => {
    if (to === (before.alias?.to ?? null)) return null;
    const {alias: _, ...after} = before;
    return {
      after: to === null ? after : {...after, alias: {to}},
      changed: true,
    };
  });
}

/**
 * Keep: the saved wiki page stays about its old tag, and is not asked
 * about again while the alias goes to the same new tag.
 * @param userId
 * @param page The page, at the address the alias was shown for.
 * @param to The new tag the user saw.
 * @return False when the page or its alias has changed since.
 */
export async function keepAlias(
  userId: UserId,
  page: Located,
  to: string,
): Promise<boolean> {
  const changed = await changeStates(userId, [page], before =>
    before.alias?.to === to && !before.alias.kept
      ? {after: {...before, alias: {to, kept: true}}, changed: true}
      : null,
  );
  return changed.length > 0;
}

/**
 * Forgets what was learned about these pages, inside the caller's
 * transaction (the store must come from it, opened 'readwrite').
 * @param store The page_state store.
 * @param ids Page ids; one with no state is fine.
 */
export async function forgetPageState(
  store: IDBObjectStore,
  ids: Iterable<string>,
): Promise<void> {
  await Promise.all(
    [...new Set(ids)].map(id => requestToPromise(store.delete(id))),
  );
}

/**
 * Hands a page's state on to the record that takes its place at the same
 * address under another id, inside the caller's transaction (the store
 * must come from it, opened 'readwrite').
 * @param store The page_state store.
 * @param userId
 * @param from The id the state is under.
 * @param to The id it goes under.
 * @return The state handed on, for noteNewItems; null when there was
 *     none.
 */
export async function handOnPageState(
  store: IDBObjectStore,
  userId: UserId,
  from: string,
  to: string,
): Promise<PageState | null> {
  const state = readPageState(await requestToPromise(store.get(from)), userId);
  if (!state) return null;
  const handed = {...state, id: to};
  await requestToPromise(store.put(handed));
  return handed;
}

/**
 * Sets or clears a page's watch state inside the caller's transaction
 * (the store must come from it, opened 'readwrite'). What else the row
 * holds stays; a row left with nothing goes.
 * @param store The page_state store.
 * @param userId
 * @param id The page's id.
 * @param watch The new state, or null to forget it.
 */
export async function putWatchState(
  store: IDBObjectStore,
  userId: UserId,
  id: string,
  watch: WatchState | null,
): Promise<void> {
  const before = readPageState(
    await requestToPromise(store.get(id)),
    userId,
  ) || {id, userId};
  const {watch: _old, ...rest} = before;
  const after: PageState = watch ? {...rest, watch} : rest;
  if (after.check || after.alias || after.watch || after.unread) {
    await requestToPromise(store.put(after));
  } else {
    await requestToPromise(store.delete(id));
  }
}

/** @return The settings row key of the account's last forum topic check. */
function topicCheckKey(userId: UserId): string {
  return `forumReadCheckedAt:${userId}`;
}

/**
 * @param settings The settings store, from the caller's transaction.
 * @param userId
 * @return When this browser last asked about the account's forum topics,
 *     or claimed the asking.
 */
async function topicCheckTime(
  settings: IDBObjectStore,
  userId: UserId,
): Promise<number | undefined> {
  const row = await requestToPromise(settings.get(topicCheckKey(userId)));
  return row && Number.isFinite(row.value) ? row.value : undefined;
}

/**
 * @param times When requests were claimed.
 * @param now
 * @return The latest that is not ahead of now, 0 for none.
 */
function lastClaim(
  times: ReadonlyArray<number | undefined>,
  now: number,
): number {
  return Math.max(
    0,
    ...times.filter(
      (time): time is number => time !== undefined && time <= now,
    ),
  );
}

/**
 * Claims the account's forum topic check (feature C, decision 3): one
 * request, or a few, about every saved topic at once, at most once every
 * WATCH_CHECK_INTERVAL_MS per browser. The watch claims' times count
 * for the gap, and this claim's time for theirs, so a browser's tabs
 * keep `gapMs` between any two of these requests. A failed check leaves
 * the claim, as a watched page's does.
 * @param userId
 * @param now
 * @param gapMs
 * @return True when this tab asks now, a wait when another request was
 *     claimed too recently, false when the check is not due.
 */
export function claimTopicCheck(
  userId: UserId,
  now: number,
  gapMs: number,
): Promise<boolean | {waitMs: number}> {
  return withStores(
    [STORE_PAGE_STATE, STORE_SETTINGS],
    'readwrite',
    async (states, settings) => {
      const last = await topicCheckTime(settings, userId);
      if (!isCheckDue(last, now)) return false;
      const rows: unknown[] = await requestToPromise(
        states.index('by_user').getAll(userId),
      );
      const latest = lastClaim(
        [
          last,
          ...rows.map(row => readPageState(row, userId)?.watch?.checkedAt),
        ],
        now,
      );
      if (now - latest < gapMs) return {waitMs: gapMs - (now - latest)};
      await requestToPromise(
        settings.put({key: topicCheckKey(userId), value: now}),
      );
      return true;
    },
  );
}

/**
 * @param before A page's state.
 * @param unread Whether Danbooru has its topic as unread.
 * @return The change, or null when it already says so.
 */
function withUnread(
  before: PageState,
  unread: boolean,
): {after: PageState; changed: boolean} | null {
  if (unread === (before.unread === true)) return null;
  const {unread: _, ...rest} = before;
  return {after: unread ? {...rest, unread: true} : rest, changed: true};
}

/**
 * Stores which saved forum topics Danbooru has as unread (feature C).
 * @param userId
 * @param pages The saved topic pages asked about, with their topics.
 * @param unread The topics Danbooru gave.
 * @return Whether any page's NEW changed.
 */
export async function recordUnreadTopics(
  userId: UserId,
  pages: ReadonlyArray<Located & {topic: number}>,
  unread: ReadonlySet<number>,
): Promise<boolean> {
  const changed = await changeStates(userId, pages, (before, {topic}) =>
    withUnread(before, unread.has(topic)),
  );
  return changed.length > 0;
}

/**
 * A forum topic was opened, which Danbooru counts as reading it
 * (`ForumTopic#mark_as_read!`): its saved pages lose NEW. No request.
 * @param userId
 * @param pages The topic's saved pages.
 * @return Whether any page's NEW changed.
 */
export async function markTopicRead(
  userId: UserId,
  pages: readonly Located[],
): Promise<boolean> {
  const changed = await changeStates(userId, pages, before =>
    withUnread(before, false),
  );
  return changed.length > 0;
}

/** What claimWatchCheck answers. */
export type WatchClaim<T extends Located> =
  /** This tab asks about the page now. */
  | {page: T}
  /** A page is due, but another check was claimed too recently. */
  | {waitMs: number}
  /** No page is due. */
  | null;

/**
 * Claims the next watched page to ask Danbooru about (feature C), in one
 * transaction, so of two tabs only one asks: the due page checked least
 * recently (never checked first, then in the order given), its
 * `checkedAt` set to now. A failed check leaves the claim, so the page
 * is asked about again a check interval later.
 * @param userId
 * @param pages The pages this tab would ask about, at their addresses;
 *     one that is no longer watched there is passed over.
 * @param now
 * @param gapMs The least time since the last claim among `pages` and the
 *     forum topic check's (claimTopicCheck), which keeps a browser's
 *     tabs together at one request per gap.
 * @param claimed Ids of pages this round claimed already: they count for
 *     the gap but are not claimed again, even when a clock set back
 *     during the round makes them due.
 */
export function claimWatchCheck<T extends Located>(
  userId: UserId,
  pages: readonly T[],
  now: number,
  gapMs: number,
  claimed: ReadonlySet<string> = new Set(),
): Promise<WatchClaim<T>> {
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE, STORE_SETTINGS],
    'readwrite',
    async (records, states, settings): Promise<WatchClaim<T>> => {
      const found = await Promise.all(
        pages.map(async page => {
          const record: PageRecord | undefined = await requestToPromise(
            records.get(page.id),
          );
          if (
            !record ||
            record.userId !== userId ||
            !isActive(record) ||
            !isWatched(record) ||
            record.url !== page.url
          ) {
            return [];
          }
          const state = readPageState(
            await requestToPromise(states.get(page.id)),
            userId,
          );
          return [{page, watch: state?.watch}];
        }),
      );
      const live = found.flat();
      const due = live
        .filter(
          ({page, watch}) => !claimed.has(page.id) && isWatchDue(watch, now),
        )
        .sort((a, b) => (a.watch?.checkedAt ?? 0) - (b.watch?.checkedAt ?? 0));
      if (!due.length) return null;
      const last = lastClaim(
        [
          ...live.map(({watch}) => watch?.checkedAt),
          await topicCheckTime(settings, userId),
        ],
        now,
      );
      if (now - last < gapMs) return {waitMs: gapMs - (now - last)};
      const {page, watch} = due[0];
      await putWatchState(states, userId, page.id, {...watch, checkedAt: now});
      return {page};
    },
  );
}

/**
 * The page being viewed shows a watched page's newest items (C.4): the
 * newest one Danbooru gave is seen, as the newest found and as a check.
 * The last seen only ever grows. The page record is left as it is, so
 * nothing syncs.
 * @param userId
 * @param page
 * @param topId The newest item's id, 0 when the list was empty.
 * @param now
 * @return Whether the page's having new items changed.
 */
export async function recordWatchVisit(
  userId: UserId,
  page: Located,
  topId: number,
  now: number,
): Promise<boolean> {
  if (!isSeenId(topId)) throw new Error('not an item id');
  const changed = await changeStates(userId, [page], (before, _, record) => {
    if (!isWatched(record)) return null;
    const watch: WatchState = before.watch ?? {};
    const after: WatchState = {
      ...watch,
      seenId: Math.max(watch.seenId ?? 0, topId),
      topId,
      checkedAt: now,
    };
    return {
      after: {...before, watch: after},
      changed: hasNewItems(watch) !== hasNewItems(after),
    };
  });
  return changed.length > 0;
}

/**
 * Everything the last check found is seen: "new only" was opened (C.4).
 * No request; the page record is left as it is.
 * @param userId
 * @param page
 * @return False when there was nothing new, or the page is no longer
 *     watched at that address.
 */
export async function markWatchSeen(
  userId: UserId,
  page: Located,
): Promise<boolean> {
  const changed = await changeStates(userId, [page], (before, _, record) => {
    const watch = before.watch;
    if (!isWatched(record) || !hasNewItems(watch)) return null;
    return {
      after: {...before, watch: {...watch, seenId: watch!.topId}},
      changed: true,
    };
  });
  return changed.length > 0;
}

/**
 * Stores the newest item a check found, while the page is still watched
 * at the address that was asked about. A page with no starting point
 * takes it as its starting point, so nothing shows as new (decision 4).
 * @param userId
 * @param page
 * @param topId The newest item's id, 0 when the list was empty.
 * @return Whether the page's having new items changed.
 */
export async function recordWatchCheck(
  userId: UserId,
  page: Located,
  topId: number,
): Promise<boolean> {
  if (!isSeenId(topId)) throw new Error('not an item id');
  const changed = await changeStates(userId, [page], (before, _, record) => {
    if (!isWatched(record)) return null;
    const watch: WatchState = before.watch ?? {};
    const after: WatchState = {...watch, seenId: watch.seenId ?? topId, topId};
    return {
      after: {...before, watch: after},
      changed: hasNewItems(watch) !== hasNewItems(after),
    };
  });
  return changed.length > 0;
}
