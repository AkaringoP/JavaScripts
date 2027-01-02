/**
 * @fileoverview The page at /grouping_tags. Everyone sees how many people share
 * groups; admins also what they do, and the switch that stops all changes.
 * Danbooru has no page there, so it is drawn in place of its "Page not
 * found".
 */
import {ask, openFreezeDialog} from './admin';
import {fetchTotals} from './api';
import {overviewFrom} from './core/overview';
import type {Overview, Totals} from './core/overview';
import {makeButton} from './dialog';
import {getViewerId, isAdmin} from './sign-in';
import {userLink} from './users';
import {BLOCKS_PAGE, element, formatTime} from './utils';

export const STATS_PAGE = '/grouping_tags';

const PERIODS = [7, 30, 90];

const COUNT = new Intl.NumberFormat('en-US');

type Cell = Node | string | number;

function toNode(cell: Cell): Node | string {
  return typeof cell === 'number' ? COUNT.format(cell) : cell;
}

/** Large numbers, each with what it counts. */
function tiles(
  ...items: Array<[label: string, value: number, more?: string]>
): HTMLElement {
  return element(
    'dl',
    'gt-tiles',
    ...items.map(([label, value, more]) =>
      element(
        'div',
        '',
        element('dt', '', label),
        element(
          'dd',
          '',
          COUNT.format(value),
          ...(more ? [element('small', '', more)] : []),
        ),
      ),
    ),
  );
}

/** A table, which scrolls by itself where it is wider than the screen. */
function table(heads: string[], rows: Cell[][], className = ''): HTMLElement {
  if (rows.length === 0) return element('p', 'gt-none', 'None yet.');
  // Numbers stand at the right, and so do their heads.
  const classOf = (column: number) =>
    typeof rows[0][column] === 'number' ? 'gt-number' : '';
  const head = heads.map((text, i) => {
    const th = element('th', classOf(i), text);
    th.scope = 'col';
    return th;
  });
  const body = rows.map(cells =>
    element(
      'tr',
      '',
      ...cells.map((cell, i) => element('td', classOf(i), toNode(cell))),
    ),
  );
  return element(
    'div',
    'gt-scroll',
    element(
      'table',
      className,
      element('thead', '', element('tr', '', ...head)),
      element('tbody', '', ...body),
    ),
  );
}

function section(title: string, ...children: Node[]): HTMLElement {
  return element('section', '', element('h2', '', title), ...children);
}

function postLink(postId: number): HTMLAnchorElement {
  const link = element('a', '', `#${postId}`);
  link.href = `/posts/${postId}`;
  return link;
}

/** The days, each with a bar as long as its changes are many. */
function dayTable(daily: Overview['daily']): HTMLElement {
  const all = daily.map(day => day.saves + day.uploads + day.reverts);
  const most = Math.max(...all);
  return table(
    ['Day (UTC)', '', 'Changes', 'Saves', 'Old groups', 'Reverts', 'People'],
    daily.map((day, i) => {
      const bar = element('div', 'gt-bar');
      bar.style.setProperty('--part', String(all[i] / most));
      const {saves, uploads, reverts, people} = day;
      return [day.day, bar, all[i], saves, uploads, reverts, people];
    }),
  );
}

/** What one of the latest changes was, and where. */
function latestRow(change: Overview['latest'][number]): Cell[] {
  const {posts, cause} = change;
  const what: Record<string, string> = {
    save: 'changed the groups',
    upload: 'shared old groups',
    revert: 'took changes back',
  };
  const where = element('span', '', postLink(change.post_id));
  if (posts > 1) where.append(` and ${COUNT.format(posts - 1)} more`);
  return [
    formatTime(change.created_at),
    userLink(change.user_id),
    what[cause] ?? cause,
    where,
  ];
}

/** What everyone did until now. */
function allTime(total: Totals): HTMLElement {
  const saves = COUNT.format(total.saves);
  const uploads = COUNT.format(total.uploads);
  return section(
    'All time',
    tiles(
      ['People', total.people],
      ['Posts with groups', total.posts],
      ['Changes', total.changes, `${saves} saves, ${uploads} old groups`],
    ),
  );
}

const PEOPLE =
  'People are users who changed or shared groups. Who only looks at them is not counted';

class StatsPage {
  private readonly content = element('div', '');
  private readonly status = element('p', 'gt-none');
  private days = PERIODS[0];
  private asked = 0;

  constructor(
    root: HTMLElement,
    private readonly viewerId: number | null,
  ) {
    this.status.setAttribute('role', 'status');
    root.append(this.status, this.content);
    if (viewerId !== null && isAdmin(viewerId)) {
      void this.showDetails(viewerId);
    } else {
      void this.showTotals();
    }
  }

  /** What everyone sees, and why it is not more when that was asked for. */
  private async showTotals(why = ''): Promise<void> {
    this.status.textContent = why || 'Loading…';
    const total = await fetchTotals();
    this.status.textContent =
      why || (total ? '' : 'The server did not answer. Try again later.');
    this.content.replaceChildren();
    if (total) {
      const note = `${PEOPLE}. The numbers are counted once an hour.`;
      this.content.append(allTime(total), element('p', 'gt-none', note));
    }
    const {viewerId} = this;
    // Only who is known here as an admin can ask again. Nobody verifies for
    // the first time on this page: that makes their changes shared, which
    // the windows for sharing say and this page does not.
    if (!why || viewerId === null || !isAdmin(viewerId)) return;
    const again = makeButton('Try again', 'outline');
    again.addEventListener('click', () => void this.showDetails(viewerId));
    this.content.append(again);
  }

  /** What admins see. */
  private async showDetails(adminId: number): Promise<void> {
    const asked = ++this.asked;
    this.status.textContent = 'Loading…';
    const answer = await ask(adminId, `overview?days=${this.days}`);
    // Another period was chosen meanwhile.
    if (asked !== this.asked) return;
    const overview =
      typeof answer === 'string' ? null : overviewFrom(answer.body);
    if (overview) {
      this.status.textContent = '';
      this.draw(overview, adminId);
      return;
    }
    const why =
      typeof answer === 'string'
        ? answer
        : 'the answer of the server could not be read';
    await this.showTotals(`The details cannot be shown: ${why}.`);
  }

  /** The period, and what stops everyone's changes. */
  private bar({frozen}: Overview, adminId: number): HTMLElement {
    const show = () => void this.showDetails(adminId);
    const period = element('select', '');
    period.setAttribute('aria-label', 'Period');
    for (const days of PERIODS) {
      period.append(new Option(`Last ${days} days`, String(days)));
    }
    period.value = String(this.days);
    period.addEventListener('change', () => {
      this.days = Number(period.value);
      show();
    });
    const state = element(
      'span',
      frozen ? 'gt-stopped' : '',
      frozen ? 'All changes are stopped.' : 'Changes are allowed.',
    );
    const freeze = makeButton(
      frozen ? 'Allow changes…' : 'Stop all changes…',
      'outline',
    );
    freeze.addEventListener('click', () =>
      openFreezeDialog(adminId, !frozen, show),
    );
    const blocks = element('a', '', 'Blocked users');
    blocks.href = BLOCKS_PAGE;
    blocks.title = 'The admin page of Highlight Important Tags, for both';
    return element('div', 'gt-stats-bar', period, state, freeze, blocks);
  }

  private draw(overview: Overview, adminId: number): void {
    const {period} = overview;
    this.content.replaceChildren(
      this.bar(overview, adminId),
      allTime(overview.total),
      section(
        `Last ${this.days} days`,
        tiles(
          ['People', period.people],
          ['For the first time', period.newcomers],
          ['Posts changed', period.posts],
          ['Changes', period.changes],
        ),
        dayTable(overview.daily),
      ),
      element(
        'div',
        'gt-columns',
        section(
          'Most active people',
          table(
            ['User', 'Saves', 'Old groups'],
            overview.topUsers.map(row => [
              userLink(row.user_id),
              row.saves,
              row.uploads,
            ]),
          ),
        ),
        section(
          'Most changed posts',
          table(
            ['Post', 'Changes', 'People'],
            overview.topPosts.map(row => [
              postLink(row.post_id),
              row.changes,
              row.people,
            ]),
          ),
        ),
      ),
      section(
        'Latest changes',
        table(
          ['Time', 'User', 'What', 'Post'],
          overview.latest.map(latestRow),
          'gt-latest',
        ),
      ),
      element(
        'p',
        'gt-none',
        `${PEOPLE}, and days without changes are left out.`,
      ),
    );
  }
}

/** Draws the page in place of Danbooru's "Page not found". */
export function openStatsPage(): void {
  const notFound = document.querySelector('#a-not-found');
  if (!notFound) return;
  document.title = 'Grouping Tags | Danbooru';
  const root = element(
    'div',
    'grouping-tags-stats',
    element('h1', '', 'Grouping Tags'),
  );
  notFound.replaceChildren(root);
  new StatsPage(root, getViewerId());
}
