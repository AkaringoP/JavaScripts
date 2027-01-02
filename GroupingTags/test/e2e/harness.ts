/**
 * @fileoverview Runs the built userscript in a browser, as a userscript
 * manager would on a post of Danbooru: Playwright Chromium, a page made here
 * in the shape Danbooru gives it (docs/danbooru/markup.md of this repository),
 * stand-ins for the GM_* functions, and every request answered by the
 * scenario. Nothing reaches the network.
 */
import {existsSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {chromium, devices} from 'playwright-core';
import type {
  Browser,
  BrowserContext,
  Locator,
  Page,
  Route,
} from 'playwright-core';

import {mergeGroups, sameGroups} from '../../src/core/merge';
import type {Groups} from '../../src/parser';

/** The bundle "vite build" writes. */
const BUNDLE = fileURLToPath(
  new URL('../../dist/groupingtags.user.js', import.meta.url),
);

/** The browser installed in the cloud environment, when there. */
const PREINSTALLED_CHROMIUM = '/opt/pw-browsers/chromium';

export const POST_ID = 9000000;
const POST_URL = `https://danbooru.donmai.us/posts/${POST_ID}`;
const STATS_URL = 'https://danbooru.donmai.us/grouping_tags';

/** The user who is logged in on the post page. */
export const VIEWER = 20;

/** Danbooru's tags with brackets, the one with the most posts first. */
const BRACKET_TAGS = [
  'under_night_in-birth_exe:late[st]',
  '00_qan[t]',
  'els_qan[t]',
  '00_qan[t]_full_saber',
  'kaina[not_arm.]',
  '00_qan[t]_(cosplay)',
  'haison_shoujo_[ni]_gaiden_~senshi_bankou~',
];

/** Danbooru's categories in the order of its sidebar. */
const CATEGORIES = [
  {id: 1, name: 'artist', heading: 'Artist'},
  {id: 3, name: 'copyright', heading: 'Copyright'},
  {id: 4, name: 'character', heading: 'Characters'},
  {id: 0, name: 'general', heading: 'General'},
  {id: 5, name: 'meta', heading: 'Meta'},
];

/** The tags of the scenarios' post, by the number of their category. */
const POST_TAGS: Record<number, string[]> = {
  1: ['some_artist'],
  3: ['some_series'],
  4: ['00_qan[t]', 'fuyuko_(some_series)', 'mei_(some_series)'],
  0: [
    '2girls',
    'black_jacket',
    'blush',
    'bow',
    'corset',
    'frilled_corset',
    'frills',
    'hair_bow',
    'jacket',
    'katana',
    'long_hair',
    'open_jacket',
    'smile',
    'sword',
    'weapon',
  ],
  5: ['commentary', 'highres'],
};

/** The lines of the tag box: the tags of one category each. */
export const LINES = Object.fromEntries(
  CATEGORIES.map(({id, name}) => [name, POST_TAGS[id].join(' ')]),
);

/**
 * The tag box as Danbooru fills it: the general tags last, and a space also
 * before each line break.
 */
export const TAG_STRING =
  ['artist', 'copyright', 'character', 'meta', 'general']
    .map(name => LINES[name])
    .join(' \n') + ' ';

/** How many tags the post has. */
export const TAG_COUNT = Object.values(POST_TAGS).flat().length;

/** What the tags imply on Danbooru, one step each. */
const IMPLICATIONS: Record<string, string[]> = {
  black_jacket: ['jacket'],
  open_jacket: ['jacket'],
  frilled_corset: ['frills', 'corset'],
  hair_bow: ['bow'],
  katana: ['sword'],
  sword: ['weapon'],
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function sidebarHtml(): string {
  return CATEGORIES.map(({id, name, heading}) => {
    const rows = POST_TAGS[id].map(
      tag => `
        <li class="flex tag-type-${id} " data-tag-name="${escapeHtml(tag)}" data-is-deprecated="false">
          <span class="mr-2"><a class="wiki-link" href="/wiki_pages/x">?</a></span>
          <span><a class="search-tag" href="/posts?tags=x">${escapeHtml(tag.replace(/_/g, ' '))}</a>&nbsp;<span class="post-count" title="10">10</span></span>
        </li>`,
    );
    return `<h3 class="${name}-tag-list">${heading}</h3>
      <ul class="${name}-tag-list">${rows.join('')}</ul>`;
  }).join('');
}

/**
 * The post page. The script at its end stands in for Danbooru's tag counter,
 * which counts every word of the box and writes the number only when it
 * changes.
 */
function postHtml(viewer: number | null): string {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="csrf-token" content="csrf">
<title>post</title>
<style>
  :root {
    --artist-tag-color: #c00004; --copyright-tag-color: #a800aa;
    --character-tag-color: #00ab2c; --general-tag-color: #0075f8;
    --meta-tag-color: #fd9200;
  }
  body { display: flex; gap: 2rem; margin: 1rem; font: 14px sans-serif; }
  ul { margin: 0; padding: 0; list-style: none; }
  .flex { display: flex; }
  #edit { flex: 1; max-width: 50rem; }
  textarea { width: 100%; height: 12rem; }
  .inline-flex { display: inline-flex; gap: 0.25rem; align-items: center; }
</style></head>
<body data-current-user-id="${viewer ?? 'null'}">
<aside id="sidebar">
  <section id="tag-list"><div class="tag-list categorized-tag-list">${sidebarHtml()}</div></section>
  <section id="post-history"><h2>History</h2><ul><li id="post-history-tags"><a href="/post_versions">Tags</a></li></ul></section>
</aside>
<section id="edit">
  <form id="form" class="simple_form edit_post" action="/posts/9000000" accept-charset="UTF-8" method="post">
    <input type="hidden" name="post[old_tag_string]" id="post_old_tag_string" value="${escapeHtml(TAG_STRING.trim())}">
    <div class="input radio_buttons optional post_rating">
      <label class="radio_buttons optional">Rating <a href="/wiki_pages/howto:rate">?</a></label>
      <span class="radio"><label><input type="radio" name="post[rating]" value="g" checked> General</label></span>
    </div>
    <div class="input string optional post_source">
      <label for="post_source">Source</label>
      <input type="text" name="post[source]" id="post_source">
    </div>
    <div class="input fixed-width-container">
      <div class="tag-editor">
        <div class="flex justify-between">
          <span class="inline-flex gap-1 items-center">
            <label for="post_tag_string">Tags</label>
            <a href="#" id="open-edit-dialog">open</a>
          </span>
          <span class="tag-count text-muted text-sm"></span>
        </div>
        <textarea name="post[tag_string]" id="post_tag_string" data-autocomplete="tag-edit" class="text-sm">${escapeHtml(TAG_STRING)}</textarea>
      </div>
    </div>
    <input type="submit" name="commit" value="Update">
  </form>
</section>
<script>
  {
    const box = document.querySelector('#post_tag_string');
    const counter = document.querySelector('.tag-count');
    let shown = -1;
    const count = () => {
      const words = box.value.split(/\\s+/).filter(Boolean).length;
      if (words === shown) return;
      shown = words;
      counter.textContent = words + ' / 20 tags';
    };
    box.addEventListener('input', count);
    count();
  }
</script>
</body></html>`;
}

/** What Danbooru answers where it has no page. */
function notFoundHtml(viewer: number | null): string {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found | Danbooru</title></head>
<body data-current-user-id="${viewer ?? 'null'}">
<div id="c-static"><div id="a-not-found"><h1>Page not found</h1></div></div>
</body></html>`;
}

/** What a scenario sets up before the script runs. */
export interface Scenario {
  /** The groups the post has on the server already. */
  saved?: Groups;
  /** The groups this browser kept before there was a server. */
  old?: Groups;
  /** The old groups came from another user. */
  isImported?: boolean;
  /** Old groups of other posts, by their ids. */
  oldElsewhere?: Record<number, Groups>;
  /** Who is logged in, null for nobody. */
  viewer?: number | null;
  /** The user has not verified their account. */
  isUnverified?: boolean;
  /** The user is an admin of the server. */
  isAdmin?: boolean;
  /** The server, when the scenario is to decide how it behaves. */
  server?: FakeServer;
  /** The page with the numbers instead of the post. */
  isStatsPage?: boolean;
  /** The script is switched off. */
  isOff?: boolean;
  /** Other implications than Danbooru's, or none at all: it does not answer. */
  implications?: Record<string, string[]> | 'no answer';
  /** Danbooru does not answer which tags have a bracket in their name. */
  noBracketTags?: boolean;
  /** A second tab of the browser that has this page. */
  sameBrowserAs?: PostPage;
  /** A phone: touch, and no mouse to hover with. */
  isPhone?: boolean;
  /** The browser cannot read the groups. */
  cannotRead?: boolean;
  /** The browser cannot open the groups from before there was a server. */
  cannotReadOld?: boolean;
}

/** A post page with the script running in it. */
export interface PostPage {
  readonly page: Page;
  readonly context: BrowserContext;
  /** The tag strings the form sent to Danbooru. */
  readonly sent: string[];
  readonly server: FakeServer;
  /** The DMails: what each request to Danbooru about one was. */
  readonly dmails: Array<{method: string; body: Record<string, unknown>}>;
  /** The paths asked of Danbooru, the page itself left out. */
  readonly requests: string[];
  /** The text of the tag box. */
  text(): Promise<string>;
  /** The text of the tag box, with `|` where the caret is. */
  box(): Promise<string>;
  /** Puts the caret at the end of the tag box. */
  focusBox(): Promise<void>;
  type(text: string): Promise<void>;
  press(...keys: string[]): Promise<void>;
  /** Replaces the text of the tag box, as a paste over everything would. */
  setText(text: string): Promise<void>;
  submit(): Promise<void>;
  /** The groups the server has for the post, null when it has none. */
  groups(): Groups | null;
  /** What is said beside the view switch, the button's text included. */
  status(): Promise<string>;
  /** Opens the post again. */
  reload(): Promise<void>;
  /** Chooses a command of the script in the userscript manager's menu. */
  runCommand(name: string): Promise<void>;
  /** The commands the script has there. */
  commands(): Promise<string[]>;
  /** The messages on the screen. */
  toasts(): Promise<string[]>;
  /** The circle left of a tag in the sidebar. */
  circle(tag: string): Locator;
  /** Makes a group of the tag alone with the menu of its circle. */
  newGroup(tag: string, name: string): Promise<void>;
  /** From now on the browser cannot save groups. */
  breakSaving(): Promise<void>;
  close(): Promise<void>;
}

/** Starts the browser the scenarios run in. */
export async function launch(): Promise<Browser> {
  const fromEnv = process.env['GROUPINGTAGS_CHROMIUM'];
  if (fromEnv) return chromium.launch({executablePath: fromEnv});
  if (existsSync(PREINSTALLED_CHROMIUM)) {
    return chromium.launch({executablePath: PREINSTALLED_CHROMIUM});
  }
  // The browser of "npx playwright-core install chromium".
  return chromium.launch();
}

/** A request of the script to one of the two servers, as it arrives there. */
export interface ServerRequest {
  method: string;
  path: string;
  query: string;
  body: Record<string, unknown> | null;
  token: string | null;
}

interface UploadBody {
  posts: Array<{post_id: number; groups: Groups}>;
}

interface ServerAnswer {
  status: number;
  body: unknown;
}

/**
 * Stands in for both servers. What they really do is tested in `server/` and
 * in Highlight Important Tags: here it is enough that saves are merged.
 */
export class FakeServer {
  readonly requests: ServerRequest[] = [];
  /** The groups of each version of the post, from version 1 on. */
  readonly versions: Groups[] = [];
  /** Answers every request, in place of the server, unless it returns null. */
  refuse: (request: ServerRequest) => ServerAnswer | 'no answer' | null = () =>
    null;

  /** What becomes of an upload of another post, `applied` when not said. */
  readonly outcomes: Record<number, string> = {};
  /** Who made each version, user 1 when not said. */
  readonly authors: number[] = [];
  /** Entries of the history that are no version. */
  readonly unshown: Array<{id: number; user_id: number; groups: Groups}> = [];
  /** How many posts a revert changes. */
  reverts = 0;
  /** How many it cannot change. */
  tooLarge = 0;
  role: 'user' | 'admin' = 'user';

  private historyBefore(before: number) {
    const versions = this.versions.map((groups, i) => ({
      id: (i + 1) * 10,
      version: i + 1,
      user_id: this.authors[i] ?? 1,
      cause: 'save',
      groups,
    }));
    const unshown = this.unshown.map(entry => ({
      ...entry,
      version: null,
      cause: 'upload',
    }));
    return [...versions, ...unshown]
      .filter(({id}) => id < before)
      .sort((a, b) => b.id - a.id)
      .slice(0, 20)
      .map(entry => ({...entry, created_at: 1_798_800_000 + entry.id * 60}));
  }

  /** Whether all changes are stopped. */
  frozen = false;
  /** What everyone may know of all groups. */
  totals: unknown = {};
  /** What an admin gets, for the days asked for. */
  overview: (days: number) => unknown = () => ({});

  get newest(): Groups {
    return this.versions.at(-1) ?? {};
  }

  /** What another user saves meanwhile. */
  add(groups: Groups) {
    this.versions.push(groups);
  }

  get state() {
    return {
      post_id: POST_ID,
      version: this.versions.length,
      groups: this.newest,
      user_id: 1,
      updated_at: 1_800_000_000,
    };
  }

  get saves(): ServerRequest[] {
    return this.requests.filter(r => r.path === `/v1/posts/${POST_ID}/groups`);
  }

  /** The ids of each request with old groups. */
  get uploads(): number[][] {
    return this.requests
      .filter(r => r.path === '/v1/uploads')
      .map(r => (r.body as unknown as UploadBody).posts.map(p => p.post_id));
  }

  private takeUpload({post_id: id, groups}: UploadBody['posts'][number]) {
    if (id !== POST_ID) return this.outcomes[id] ?? 'applied';
    if (this.versions.length > 0) return 'kept';
    this.add(groups);
    return 'applied';
  }

  answer(request: ServerRequest): ServerAnswer | 'no answer' {
    this.requests.push(request);
    const refused = this.refuse(request);
    if (refused) return refused;
    switch (request.path) {
      case '/v1/auth/challenge':
        return {status: 200, body: {challenge: 'code-1'}};
      case '/v1/auth/verify':
        return {
          status: 200,
          body: {ok: true, token: 'new', role: this.role, expires_at: 4e9},
        };
      case '/v1/uploads': {
        const {posts} = request.body as unknown as UploadBody;
        const answers = posts.map(post => ({
          post_id: post.post_id,
          outcome: this.takeUpload(post),
        }));
        return {status: 200, body: {posts: answers}};
      }
      case `/v1/posts/${POST_ID}/history`: {
        const before = new URLSearchParams(request.query).get('before');
        const body = this.historyBefore(Number(before ?? Infinity));
        return {status: 200, body};
      }
      case '/v1/admin/reverts':
        return {
          status: 200,
          body: {
            posts: Array.from({length: this.reverts}, (_, i) => i + 1),
            too_large: Array.from({length: this.tooLarge}, (_, i) => i + 90),
            cursor: null,
          },
        };
      case '/v1/admin/freeze':
        this.frozen = request.body?.['on'] === true;
        return {status: 200, body: {frozen: this.frozen}};
      case '/v1/stats':
        return {status: 200, body: this.totals};
      case '/v1/admin/overview': {
        const days = new URLSearchParams(request.query).get('days');
        return {status: 200, body: this.overview(Number(days))};
      }
      case `/v1/posts/${POST_ID}`:
        return {status: 200, body: this.state};
      case `/v1/posts/${POST_ID}/groups`: {
        const {base, groups} = request.body as {base: number; groups: Groups};
        const from = this.versions[base - 1] ?? {};
        const merged = mergeGroups(from, groups, this.newest);
        if (!sameGroups(merged, this.newest)) this.add(merged);
        return {status: 200, body: this.state};
      }
      default:
        return {status: 404, body: {error: 'not_found'}};
    }
  }
}

/** What the page calls in place of a userscript manager's request. */
type AskServer = (
  request: ServerRequest,
) => Promise<ServerAnswer | 'no answer'>;

/**
 * Runs in the page before its scripts: the values a userscript manager keeps,
 * which outlive the page, and its requests, which go to the fake server.
 */
function gmStandIns(first: Record<string, unknown>) {
  const key = 'userscript manager';
  const values: Record<string, unknown> = JSON.parse(
    localStorage.getItem(key) ?? JSON.stringify(first),
  );
  const keep = () => localStorage.setItem(key, JSON.stringify(values));
  const commands: Record<string, () => void> = {};
  Object.assign(window, {
    menuCommands: commands,
    GM_registerMenuCommand: (name: string, run: () => void) => {
      commands[name] = run;
    },
    GM_xmlhttpRequest: async (details: {
      method: string;
      url: string;
      headers: Record<string, string>;
      data?: string;
      onload: (res: {status: number; responseText: string}) => void;
      ontimeout: () => void;
    }) => {
      const {askServer} = window as unknown as {askServer: AskServer};
      const answer = await askServer({
        method: details.method,
        path: new URL(details.url).pathname,
        query: new URL(details.url).search,
        body: details.data ? JSON.parse(details.data) : null,
        token:
          details.headers['Authorization']?.slice('Bearer '.length) ?? null,
      });
      if (answer === 'no answer') return details.ontimeout();
      details.onload({
        status: answer.status,
        responseText: JSON.stringify(answer.body),
      });
    },
    GM_getValue: (key: string, fallback: unknown) =>
      key in values ? values[key] : fallback,
    GM_setValue: (key: string, value: unknown) => {
      values[key] = value;
      keep();
    },
    GM_deleteValue: (key: string) => {
      delete values[key];
      keep();
    },
  });
}

/** Writes groups of posts as a version from before the server did. */
function writeOldGroups(
  rows: Array<{postId: number; isImported: boolean; groups: Groups}>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('GroupingTagsDB', 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore('post_tags', {keyPath: 'postId'});
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const transaction = request.result.transaction('post_tags', 'readwrite');
      for (const row of rows) {
        transaction.objectStore('post_tags').put({...row, updatedAt: 1});
      }
      transaction.oncomplete = () => {
        request.result.close();
        resolve();
      };
      transaction.onerror = () => reject(transaction.error);
    };
  });
}

function breakStore(method: string) {
  IDBObjectStore.prototype[method as 'get' | 'put'] = () => {
    throw new DOMException('The store is broken.', 'UnknownError');
  };
}

function breakOldStore() {
  const open = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function (name, version) {
    if (name === 'GroupingTagsDB') {
      throw new DOMException('The database is broken.', 'UnknownError');
    }
    return open.call(this, name, version);
  };
}

/** Opens the post and runs the script in it. */
export async function openPost(
  browser: Browser,
  scenario: Scenario = {},
): Promise<PostPage> {
  const sent: string[] = [];
  const requests: string[] = [];
  const dmails: PostPage['dmails'] = [];
  const viewer = scenario.viewer === undefined ? VIEWER : scenario.viewer;
  const server =
    scenario.server ?? scenario.sameBrowserAs?.server ?? new FakeServer();
  if (scenario.saved) server.add(scenario.saved);
  const context =
    scenario.sameBrowserAs?.context ??
    (await browser.newContext(
      scenario.isPhone
        ? devices['Pixel 7']
        : {viewport: {width: 1200, height: 900}},
    ));
  const page = await context.newPage();

  const implications = scenario.implications ?? IMPLICATIONS;
  await page.route('**/*', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href === STATS_URL) {
      const body = notFoundHtml(viewer);
      return route.fulfill({status: 404, contentType: 'text/html', body});
    }
    if (url.href === POST_URL && request.method() === 'GET') {
      return route.fulfill({contentType: 'text/html', body: postHtml(viewer)});
    }
    if (url.href === POST_URL) {
      const form = new URLSearchParams(request.postData() ?? '');
      sent.push((form.get('post[tag_string]') ?? '').replace(/\r\n/g, '\n'));
      return route.fulfill({contentType: 'text/html', body: 'saved'});
    }
    if (url.pathname.startsWith('/dmails')) {
      dmails.push({method: request.method(), body: request.postDataJSON()});
      return route.fulfill({json: {id: 5, key: 'dmail-key'}});
    }
    requests.push(url.pathname);
    if (url.pathname === '/users.json') {
      const ids = url.searchParams.get('search[id]')?.split(',') ?? [];
      return route.fulfill({
        json: ids.map(id => ({
          id: Number(id),
          name: `name_${id}`,
          level_string: id === '5' ? 'Gold' : 'Member',
        })),
      });
    }
    if (url.pathname === '/tags.json') {
      if (scenario.noBracketTags) return route.abort();
      return route.fulfill({json: BRACKET_TAGS.map(name => ({name}))});
    }
    if (url.pathname === '/tag_implications.json') {
      if (implications === 'no answer') return route.abort();
      const rows = url.searchParams
        .getAll('search[antecedent_name_array][]')
        .flatMap(from =>
          (implications[from] ?? []).map(to => ({
            antecedent_name: from,
            consequent_name: to,
          })),
        );
      return route.fulfill({json: rows});
    }
    return route.abort();
  });

  const kept: Record<string, unknown> = {
    grouping_tags_enabled: !scenario.isOff,
  };
  if (viewer !== null && !scenario.isUnverified) {
    kept[`grouping_tags_token.${viewer}`] = {
      token: 'good',
      expiresAt: 4e9,
      isAdmin: scenario.isAdmin === true,
      verifiedAt: Date.now(),
    };
  }
  await page.exposeFunction('askServer', (request: ServerRequest) =>
    server.answer(request),
  );
  await page.addInitScript(gmStandIns, kept);

  const oldRows = Object.entries(scenario.oldElsewhere ?? {}).map(
    ([id, groups]) => ({postId: Number(id), isImported: false, groups}),
  );
  if (scenario.old) {
    const isImported = scenario.isImported === true;
    oldRows.push({postId: POST_ID, isImported, groups: scenario.old});
  }

  let sentBefore = 0;
  /** Waits for the page a form on its way leads to. */
  const arrive = async () => {
    if (sent.length > sentBefore) await page.getByText('saved').waitFor();
    sentBefore = sent.length;
  };
  const isUnread = scenario.cannotRead || scenario.cannotReadOld;
  const open = async () => {
    // A form on its way would take the page elsewhere again.
    await arrive();
    await page.goto(scenario.isStatsPage ? STATS_URL : POST_URL, {
      waitUntil: 'domcontentloaded',
    });
    if (oldRows.length > 0) await page.evaluate(writeOldGroups, oldRows);
    if (scenario.cannotRead) await page.evaluate(breakStore, 'get');
    if (scenario.cannotReadOld) await page.evaluate(breakOldStore);
    await page.addScriptTag({content: readFileSync(BUNDLE, 'utf8')});
    if (scenario.isOff || scenario.isStatsPage) return;
    // The circles come after the script read the groups.
    await page
      .locator(isUnread ? '.grouping-tags-toast' : '.gt-ghost')
      .first()
      .waitFor({state: 'attached'});
  };
  await open();

  const box = page.locator('#post_tag_string');
  const post: PostPage = {
    page,
    context,
    sent,
    server,
    dmails,
    requests,
    text: () => box.inputValue(),
    box: () =>
      box.evaluate((el: HTMLTextAreaElement) => {
        const {value, selectionStart: caret} = el;
        return value.slice(0, caret) + '|' + value.slice(caret);
      }),
    focusBox: () =>
      box.evaluate((el: HTMLTextAreaElement) => {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }),
    type: text => page.keyboard.type(text, {delay: 5}),
    press: async (...keys) => {
      for (const key of keys) await page.keyboard.press(key);
    },
    setText: async text => {
      await box.focus();
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(text);
    },
    submit: () => page.locator('#form input[type=submit]').click(),
    groups: () =>
      Object.keys(server.newest).length > 0 ? server.newest : null,
    status: async () =>
      (await page.locator('.grouping-tags-status').textContent()) ?? '',
    reload: open,
    runCommand: name =>
      page.evaluate(
        name =>
          (
            window as unknown as {menuCommands: Record<string, () => void>}
          ).menuCommands[name](),
        name,
      ),
    commands: () =>
      page.evaluate(() =>
        Object.keys((window as unknown as {menuCommands: object}).menuCommands),
      ),
    toasts: () => page.locator('.grouping-tags-toast').allTextContents(),
    circle: tag =>
      page.locator(
        `#tag-list li[data-tag-name="${tag}"] > .grouping-tags-indicator`,
      ),
    newGroup: async (tag, name) => {
      await post.circle(tag).click();
      await page
        .locator('.grouping-tags-menu > .grouping-tags-menu-row')
        .click();
      await page.locator('.grouping-tags-menu-input').fill(name);
      await page.keyboard.press('Enter');
      await page.locator('.grouping-tags-menu').waitFor({state: 'detached'});
      // The window that asks for more tags of the group.
      const picker = page.locator('.grouping-tags-pick');
      const done = await picker
        .getByRole('button', {name: 'Done'})
        .elementHandle();
      await done!.click();
      // This window: a save that fails opens another.
      await page.waitForFunction(el => !el.isConnected, done);
    },
    breakSaving: () => page.evaluate(breakStore, 'put'),
    close: async () => {
      // A page closed while a form takes it elsewhere is not closed at once:
      // the browser waits for it, and on a slow machine without an end.
      await arrive();
      await page.close();
      if (!scenario.sameBrowserAs) await context.close();
    },
  };
  return post;
}
