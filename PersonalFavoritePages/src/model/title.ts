// Suggested titles for the open page (phase 2, T2.4).
import {
  MEMO_MAX,
  SITE_ORIGIN,
  TEXT_READ_FACTOR,
  TITLE_MAX,
  TITLE_SUFFIX_PATTERN,
  UNSAFE_TEXT,
} from '../config';

/**
 * Trims and cuts text to `max` characters without splitting surrogate
 * pairs. Cut text is trimmed at its end again, so text that went through
 * here once comes out the same a second time.
 */
export function clampText(value: unknown, max: number): string {
  const chars = Array.from(
    String(value === null || value === undefined ? '' : value).trim(),
  );
  return chars.slice(0, max).join('').trimEnd();
}

/**
 * A memo as it is kept: no whitespace in front, and whitespace at the end,
 * however much, as one space (user request, 2026-12-02). Tags copied from
 * a memo into Danbooru's tag box then end on a space, so its autocomplete
 * stays shut. Whitespace inside is the memo's own.
 * @param value
 * @param max Characters kept, before the end is tidied.
 */
export function clampMemo(value: unknown, max: number): string {
  const text = String(value === null || value === undefined ? '' : value);
  return Array.from(text.replace(/^\s+/, ''))
    .slice(0, max)
    .join('')
    .replace(/\s+$/, ' ');
}

/**
 * Text as it is kept, whoever it came from (a field, the page's title, a
 * file): no hidden or direction-changing characters, a single line where
 * it must be, within its limit. Saving and importing share it, so a
 * record reads the same here as in a file made from it; cleaning what
 * was cleaned changes nothing.
 * @param value
 * @param max
 * @param multiline Keeps newlines and tabs (memos).
 */
export function cleanText(
  value: unknown,
  max: number,
  multiline: boolean,
): string {
  // Only as much as could ever be kept is read (TEXT_READ_FACTOR).
  const text = String(value === null || value === undefined ? '' : value)
    .slice(0, max * TEXT_READ_FACTOR)
    .replace(UNSAFE_TEXT, '');
  // A memo keeps its lines and one space at its end.
  return multiline
    ? clampMemo(text.replace(/\r\n?/g, '\n'), max)
    : clampText(text.replace(/\s+/g, ' '), max);
}

/** @return A title as records keep it; may be empty. */
export function cleanTitle(value: unknown): string {
  return cleanText(value, TITLE_MAX, false);
}

/** @return A memo as records keep it. */
export function cleanMemo(value: unknown): string {
  return cleanText(value, MEMO_MAX, true);
}

/**
 * Readable title built from the URL itself, for pages without a usable
 * document title (Add URL, API addresses).
 */
export function fallbackTitle(url: string): string {
  const {pathname, search} = new URL(url, SITE_ORIGIN);
  const decode = (text: string) => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };
  // Decoding can bring out line breaks and hidden characters.
  return cleanTitle(decode(pathname) + decode(search.replace(/\+/g, ' ')));
}

/**
 * Title of the open page without Danbooru's " | Danbooru" suffix
 * (Resolved 15).
 * @param url The page's sanitized URL, used as the fallback.
 */
export function extractTitle(url: string): string {
  const title = clampText(
    document.title.replace(TITLE_SUFFIX_PATTERN, ''),
    TITLE_MAX,
  );
  return title && !/^https?:\/\//.test(title) ? title : fallbackTitle(url);
}

/**
 * The page's own search form: a GET form from Danbooru's search_form_for
 * with a submit button, whose action is this page. That skips the subnav
 * quick search, which has no submit button (Resolved 15, 16). Read from
 * the attributes: a field named "method" or "action" inside a form takes
 * over form.method and form.action (Resolved 60).
 */
export function findSearchForm(): HTMLFormElement | null {
  const actionPath = (form: HTMLFormElement) => {
    try {
      return new URL(form.getAttribute('action') || '', location.href).pathname;
    } catch {
      return '';
    }
  };
  const forms = document.querySelectorAll<HTMLFormElement>('form.search-form');
  return (
    [...forms].find(
      form =>
        (form.getAttribute('method') || 'get').toLowerCase() === 'get' &&
        form.querySelector('[type="submit"]') !== null &&
        actionPath(form) === location.pathname,
    ) || null
  );
}

/**
 * The main condition of a search page: the first text field of its search
 * form (Name, Tag, Tags, ...) that has a value. Read from the saved URL,
 * not the field, so an edited but unsubmitted field cannot leak in.
 * @param url The page's sanitized URL.
 * @return Empty when there is no such form or value.
 */
export function searchSummary(url: string): string {
  const form = findSearchForm();
  if (!form) return '';
  const params = new URL(url).searchParams;
  const fields = form.querySelectorAll<HTMLInputElement>(
    'input[type="text"][name], input[type="search"][name]',
  );
  for (const field of fields) {
    const value = (params.get(field.name) || '').trim();
    if (value) return value;
  }
  return '';
}

/**
 * Suggested title for the open page: its document title, plus the main
 * search condition on search pages, so the same page saved with other
 * conditions stays distinguishable, e.g. "Related tags | user:AkaringoP"
 * (Resolved 23).
 * @param url The page's sanitized URL.
 */
export function suggestTitle(url: string): string {
  const base = extractTitle(url);
  const summary = searchSummary(url);
  if (!summary || base.toLowerCase().includes(summary.toLowerCase())) {
    return base;
  }
  return clampText(`${base} | ${summary}`, TITLE_MAX);
}
