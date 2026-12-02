// What runs at document-start, before Danbooru's page exists (phase 2,
// T2.6). The script runs at document-start so the list page can hide
// Danbooru's 404 content before it is ever painted (Resolved 25), and so
// a forum topic or report saved to follow its newest state moves on
// before its first page shows (Resolved 34, 48); everything else waits
// for the parsed document. Keep this minimal (CLAUDE.md).
import {
  FORUM_LIMIT_MAX,
  FORUM_POSTS_PER_PAGE,
  FORUM_TOPIC_PATTERN,
  LATEST_CLOAK_CSS,
  LATEST_CLOAK_ID,
  LIST_CLOAK_CSS,
  LIST_CLOAK_ID,
  LIST_PATH,
  LOG_PREFIX,
} from '../config';
import {isLatest, isReportUrl, openableUrl} from '../model/latest';
import {injectStyles} from '../ui/dom';
import {showToast} from '../ui/toast';
import {retitleListPage} from '../features/list-page/title';

/**
 * Everything the script does before the document is parsed: the list
 * page's cloak and tab title, and the moves to a topic's newest page or a
 * report's latest date. main.ts calls it first.
 */
export function runDocumentStart(): void {
  if (location.pathname === LIST_PATH) {
    injectStyles(LIST_CLOAK_ID, LIST_CLOAK_CSS);
    retitleListPage();
  }
  openLatestForumPage();
  openLatestReport();
}

/**
 * Moves a topic opened as ?page=last on to its newest page. Runs at
 * document-start: the topic's post count comes from a small JSON request
 * while Danbooru's page 1 is still loading, and the page number follows
 * Danbooru's own "page N" link (ForumTopic#last_page). Wherever the link
 * was opened from (list, popover, new tab), this is where it lands.
 */
export function openLatestForumPage(): void {
  const match = FORUM_TOPIC_PATTERN.exec(location.pathname);
  if (!match || !isLatest(location.href)) return;
  injectStyles(LATEST_CLOAK_ID, LATEST_CLOAK_CSS);
  const here = new URL(location.href);
  const limit = here.searchParams.get('limit');
  const perPage = limit
    ? Math.min(Math.max(parseInt(limit, 10) || 0, 1), FORUM_LIMIT_MAX)
    : FORUM_POSTS_PER_PAGE;
  const uncloak = () => document.getElementById(LATEST_CLOAK_ID)?.remove();
  // Page 1 is what Danbooru is showing already: only the address changes.
  const stay = () => {
    here.searchParams.delete('page');
    history.replaceState(history.state, '', here.href);
    uncloak();
    // Without <html> yet, injectStyles adds the cloak only once it
    // appears; this catches that late one too.
    document.addEventListener('DOMContentLoaded', uncloak, {once: true});
  };
  fetch(`/forum_topics/${match[1]}.json?only=response_count`, {
    credentials: 'same-origin',
    headers: {Accept: 'application/json'},
  })
    .then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json() as Promise<{response_count?: unknown}>;
    })
    .then(({response_count: count}) => {
      if (!Number.isFinite(count)) throw new Error('no response_count');
      // A finite number, as just checked.
      const page = Math.max(Math.ceil((count as number) / perPage), 1);
      if (page === 1) {
        stay();
        return;
      }
      here.searchParams.set('page', String(page));
      location.replace(here.href);
    })
    .catch(err => {
      console.warn(LOG_PREFIX, 'latest forum page unavailable', err);
      stay();
      const report = () =>
        showToast('Could not find the latest page; showing page 1.', {
          error: true,
        });
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', report, {once: true});
      } else {
        report();
      }
    });
}

/**
 * Moves a report opened with search[to]=latest on to tomorrow's end date
 * (Resolved 48). The script's own links already carry the date
 * (openableUrl); this catches the address typed, pasted or opened from
 * elsewhere. No lookup is needed, so it moves at once.
 */
export function openLatestReport(): void {
  if (!isReportUrl(location.href) || !isLatest(location.href)) return;
  location.replace(openableUrl(location.href));
}
