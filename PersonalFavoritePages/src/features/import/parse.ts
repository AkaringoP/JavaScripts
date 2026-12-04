// Import: reading a file (phase 2, T2.4 #7; PLAN D10).
// A file or pasted text may come from anyone, so it is read as data only:
// JSON.parse, nothing over the size and count limits, and every entry
// rebuilt from the fields it is allowed to have, each checked. URLs pass
// the same gate as everything saved (sanitizeUrl, D13). Only a Sync
// export of this very account merges into it; anything else can only add
// pages. Nothing is written until the preview's Apply, and then in one
// transaction.
import {
  ENTRY_LIMIT,
  EXPORT_SCHEMA_VERSION,
  IMPORT_ID_PATTERN,
  IMPORT_MAX_CHARS,
  IMPORT_MAX_ENTRIES,
  IMPORT_MAX_URL,
  IMPORT_MAX_VALUES,
  IMPORT_NAME_MAX,
  PREFILLED_FORM_PATTERN,
} from '../../config';
import {isPlainObject} from '../../model/json';
import {
  cleanMemo,
  cleanText,
  cleanTitle,
  fallbackTitle,
} from '../../model/title';
import {routedPath, SanitizedUrl, sanitizeUrl} from '../../model/url';
import type {UrlCheck} from '../../model/url';
import type {User} from '../../model/user';

/** An entry of a file in Add mode: what a new page is made from. */
export type AddEntry = {url: SanitizedUrl; title: string; memo: string};

/** An entry of a file in Sync mode: a whole record, minus the account. */
export type SyncEntry = AddEntry & {
  /** Absent in files from before A2: the record here keeps its own. */
  tagMemo?: boolean;
  /** Absent in files from before v2.3: the record here keeps its own. */
  watch?: boolean;
  id: string;
  sortOrder: number;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
};

export type ImportMode = 'sync' | 'add';

/** What parseImport made of a file: an error, or the checked entries. */
export type ParsedImport =
  | {ok: false; error: string}
  | {
      ok: true;
      mode: 'sync';
      userName: string;
      pages: SyncEntry[];
      invalid: Record<string, number>;
    }
  | {
      ok: true;
      mode: 'add';
      userName: string;
      pages: AddEntry[];
      invalid: Record<string, number>;
    };

/** A file that was read: what the preview and Apply work from. */
export type ReadImport = Extract<ParsedImport, {ok: true}>;

/**
 * Counts the values in JSON text without parsing it: each value after
 * the first in an array or object follows a comma, and each array or
 * object opens with a bracket. Text inside strings is skipped, so
 * DText's [[wiki]] and {{search}} in a memo count for nothing
 * (Resolved 60).
 * @param text
 * @param max Counting stops past this.
 * @return Exact for valid JSON, up to `max` + 1.
 */
export function countJsonValues(text: string, max: number): number {
  let count = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (inString) {
      if (code === 0x5c) {
        i++; // A backslash: the escaped character cannot end the string.
      } else if (code === 0x22) {
        inString = false;
      }
    } else if (code === 0x22) {
      inString = true;
    } else if (code === 0x2c || code === 0x5b || code === 0x7b) {
      if (++count > max) return count;
    }
  }
  return count;
}

/**
 * @param value
 * @param now
 * @return A usable timestamp (none later than now), or null.
 */
export function importedTime(value: unknown, now: number): number | null {
  // Number.isFinite has just said it is a number.
  return Number.isFinite(value) && (value as number) >= 0
    ? Math.min(value as number, now)
    : null;
}

/**
 * One entry of a file, rebuilt from its allowed fields. Add mode needs a
 * page's URL, title and memo only; Sync also takes its id, place, pin
 * and timestamps, all checked.
 * @param raw
 * @param mode
 * @param now
 * @return `page` is null for a removal in Add mode, which is skipped
 *     without counting as invalid.
 */
export function readImportedPage(
  raw: unknown,
  mode: ImportMode,
  now: number,
): {ok: true; page: AddEntry | SyncEntry | null} | {ok: false; reason: string} {
  if (
    !isPlainObject(raw) ||
    typeof raw.url !== 'string' ||
    raw.url.length > IMPORT_MAX_URL ||
    !['string', 'undefined'].includes(typeof raw.title) ||
    !['string', 'undefined'].includes(typeof raw.memo)
  ) {
    return {ok: false, reason: 'malformed'};
  }
  const checked = readUrl(raw.url, mode);
  if (!checked.ok) return {ok: false, reason: checked.reason};
  // The checks above leave only a string or nothing in title and memo.
  // Cleaned as saving cleans them (cleanText), so a record reads the same
  // from a file as it is kept.
  const page = {
    url: checked.url,
    title: cleanTitle(raw.title) || fallbackTitle(checked.url),
    memo: cleanMemo(raw.memo),
  };
  if (mode === 'add') {
    // Removals in another account's file mean nothing here.
    return {
      ok: true,
      page: raw.deletedAt === undefined || raw.deletedAt === null ? page : null,
    };
  }
  const createdAt = importedTime(raw.createdAt, now);
  const updatedAt = importedTime(raw.updatedAt, now);
  const deletedAt =
    raw.deletedAt === null ? null : importedTime(raw.deletedAt, now);
  if (
    typeof raw.id !== 'string' ||
    !IMPORT_ID_PATTERN.test(raw.id) ||
    !Number.isFinite(raw.sortOrder) ||
    createdAt === null ||
    updatedAt === null ||
    (raw.deletedAt !== null && deletedAt === null) ||
    !['boolean', 'undefined'].includes(typeof raw.pinned) ||
    !['boolean', 'undefined'].includes(typeof raw.tagMemo) ||
    !['boolean', 'undefined'].includes(typeof raw.watch)
  ) {
    return {ok: false, reason: 'malformed'};
  }
  return {
    ok: true,
    page: {
      ...page,
      id: raw.id,
      // Number.isFinite has just said it is a number.
      sortOrder: raw.sortOrder as number,
      pinned: raw.pinned === true,
      ...(typeof raw.tagMemo === 'boolean' ? {tagMemo: raw.tagMemo} : {}),
      ...(typeof raw.watch === 'boolean' ? {watch: raw.watch} : {}),
      createdAt,
      updatedAt,
      deletedAt,
    },
  };
}

/**
 * The save gate's verdict on an entry's URL. In Add mode, where the file
 * may be anyone's, the two form pages lose their query (final review
 * R14; Danbooru 03c4210): the upload page submits the ?url= it opens
 * with at once (file_upload_component.js), and the message composer is
 * filled in from its query. /uploads/batch goes on to the upload page.
 * @param input
 * @param mode
 */
function readUrl(input: string, mode: ImportMode): UrlCheck {
  const checked = sanitizeUrl(input);
  if (!checked.ok || mode !== 'add') return checked;
  const url = new URL(checked.url);
  if (!url.search || !PREFILLED_FORM_PATTERN.test(routedPath(url.pathname))) {
    return checked;
  }
  url.search = '';
  return sanitizeUrl(url.href);
}

/**
 * Reads an export (D10). Sync mode only for a Backup export of
 * this very account; any other file (another account's, or a Share
 * export) can only add pages, so it can never change or remove one.
 * @param text
 * @param user
 * @param now No time in the file is read as later than this.
 */
export function parseImport(
  text: string,
  user: User,
  now = Date.now(),
): ParsedImport {
  const fail = (error: string): ParsedImport => ({ok: false, error});
  if (typeof text !== 'string' || !text.trim()) {
    return fail('Nothing to import.');
  }
  if (text.length > IMPORT_MAX_CHARS) {
    return fail('This is too large to import (over 20 MB).');
  }
  // Far more values than an export could hold is a flood of tiny ones
  // (objects, arrays, strings), turned away before parsing would build
  // them all.
  if (countJsonValues(text, IMPORT_MAX_VALUES) > IMPORT_MAX_VALUES) {
    return fail('This has too many entries.');
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail('This is not a Favorite Pages export.');
  }
  if (
    !isPlainObject(data) ||
    data.schema_version !== EXPORT_SCHEMA_VERSION ||
    !Array.isArray(data.pages)
  ) {
    return fail('This is not a Favorite Pages export.');
  }
  if (data.pages.length > IMPORT_MAX_ENTRIES) {
    return fail('This has too many entries.');
  }
  const saved = data.pages.filter(
    raw =>
      isPlainObject(raw) &&
      (raw.deletedAt === undefined || raw.deletedAt === null),
  ).length;
  if (saved > ENTRY_LIMIT) {
    return fail(
      `This has more than ${ENTRY_LIMIT.toLocaleString('en')} ` +
        'pages, the most Favorite Pages keeps.',
    );
  }
  const mode =
    data.kind === 'sync' && data.user_id === user.id ? 'sync' : 'add';
  const pages = [];
  const invalid: Record<string, number> = {};
  const seen = new Set();
  for (const raw of data.pages) {
    // Either mode's entry; `id` is there in Sync mode only.
    const {ok, page, reason} = readImportedPage(raw, mode, now) as {
      ok: boolean;
      page?: (AddEntry & Partial<SyncEntry>) | null;
      reason?: string;
    };
    let why = ok ? null : reason;
    if (page && (seen.has(page.url) || (page.id && seen.has(page.id)))) {
      why = 'duplicate';
    }
    if (why) {
      invalid[why] = (invalid[why] || 0) + 1;
    } else if (page) {
      seen.add(page.url);
      if (page.id) seen.add(page.id);
      pages.push(page);
    }
  }
  const userName =
    typeof data.user_name === 'string'
      ? cleanText(data.user_name, IMPORT_NAME_MAX, false)
      : '';
  // The entries are the ones `mode` asked readImportedPage for.
  return {ok: true, mode, userName, pages, invalid} as ParsedImport;
}

/**
 * @param file
 * @return Its text, refused before reading when too large.
 */
export function readImportFile(file: File): Promise<string> {
  if (file.size > IMPORT_MAX_CHARS) {
    return Promise.reject(new Error('This file is too large (over 20 MB).'));
  }
  if (file.text) return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
