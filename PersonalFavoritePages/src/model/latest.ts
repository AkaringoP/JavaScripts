// Pages saved to follow their newest state: forum topics and reports
// (phase 2, T2.4).
import {
  FORUM_TOPIC_PATTERN,
  LATEST_DATE,
  LATEST_PAGE,
  REPORT_END_PARAM,
  REPORT_PATTERN,
  SITE_ORIGIN,
} from '../config';

/** How a page follows its newest state: by last page, or by end date. */
export type LatestKind = 'page' | 'date';

/**
 * @param url An absolute or site-relative URL.
 * @return Whether it is a forum topic's page.
 */
export function isForumTopicUrl(url: string): boolean {
  return FORUM_TOPIC_PATTERN.test(new URL(url, SITE_ORIGIN).pathname);
}

/**
 * @param url An absolute or site-relative URL.
 * @return Whether it is one of Danbooru's reports.
 */
export function isReportUrl(url: string): boolean {
  return REPORT_PATTERN.test(new URL(url, SITE_ORIGIN).pathname);
}

/**
 * Pages that can be saved to follow their newest state: a forum topic
 * opens at its last page (Resolved 34), a report ends on the latest date
 * (Resolved 48).
 * @param url An absolute or site-relative URL.
 * @return 'page', 'date', or null for any other page.
 */
export function latestKind(url: string): LatestKind | null {
  if (isForumTopicUrl(url)) return 'page';
  if (isReportUrl(url)) return 'date';
  return null;
}

/** The save dialog's checkbox for each latestKind. */
export const LATEST_LABELS = Object.freeze({
  page: 'Open the latest page',
  date: 'End on the latest date',
});

/**
 * @param url An absolute or site-relative URL.
 * @return Whether it asks for the newest page (?page=last) or, on a
 *     report, the latest end date.
 */
export function isLatest(url: string): boolean {
  const params = new URL(url, SITE_ORIGIN).searchParams;
  return latestKind(url) === 'date'
    ? params.get(REPORT_END_PARAM) === LATEST_DATE
    : params.get('page') === LATEST_PAGE;
}

/**
 * @param days From today: 0 today, 1 tomorrow.
 * @return That local date as YYYY-MM-DD, the form of Danbooru's date
 *     fields.
 */
export function localDate(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-` + pad(date.getDate())
  );
}

/**
 * Whether a page saved from here follows its newest state unless the
 * dialog's box is unticked: always for a forum topic; for a report only
 * when it already ends today or later (or has no end date), so a range
 * in the past stays as it was.
 * @param url A sanitized URL.
 */
export function latestByDefault(url: string): boolean {
  const kind = latestKind(url);
  if (kind !== 'date') return kind === 'page';
  const end = new URL(url).searchParams.get(REPORT_END_PARAM);
  if (!end || end === LATEST_DATE) return true;
  // ISO dates compare as text.
  return /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= localDate(0);
}

/**
 * The address to open a saved page at: a report's latest end becomes
 * tomorrow's date, so Danbooru never sees the word (Resolved 48). A
 * topic's ?page=last needs the post count, which the topic page fetches
 * on arrival (openLatestForumPage), so it is left for that.
 * @param url A saved URL.
 */
export function openableUrl(url: string): string {
  if (latestKind(url) !== 'date' || !isLatest(url)) return url;
  const next = new URL(url, SITE_ORIGIN);
  next.searchParams.set(REPORT_END_PARAM, localDate(1));
  return next.href;
}

/**
 * A URL set to follow its newest state, or taken off it (Resolved 34,
 * 48). Off drops ?page=last (page 1) on a topic, and fixes a report's end
 * on the date it would open with now. Other URLs pass through.
 * @param url A sanitized URL.
 * @return Still in sanitizeUrl's canonical form.
 */
export function withLatest<T extends string>(url: T, on: boolean): T {
  const kind = latestKind(url);
  if (!kind || (!on && !isLatest(url))) return url;
  const next = new URL(url);
  if (kind === 'date') {
    next.searchParams.set(REPORT_END_PARAM, on ? LATEST_DATE : localDate(1));
  } else if (on) {
    next.searchParams.set('page', LATEST_PAGE);
  } else {
    next.searchParams.delete('page');
  }
  // The result keeps sanitizeUrl's canonical form, so it is still a T.
  return next.href as T;
}
