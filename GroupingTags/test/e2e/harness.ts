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

import type {Groups} from '../../src/parser';

/** The bundle "vite build" writes. */
const BUNDLE = fileURLToPath(
  new URL('../../dist/groupingtags.user.js', import.meta.url),
);

/** The browser installed in the cloud environment, when there. */
const PREINSTALLED_CHROMIUM = '/opt/pw-browsers/chromium';

const POST_URL = 'https://danbooru.donmai.us/posts/9000000';

/** Danbooru's categories in the order of its sidebar and its tag string. */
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

/** The tag box as Danbooru fills it: a space also before each line break. */
export const TAG_STRING =
  CATEGORIES.map(({name}) => LINES[name]).join(' \n') + ' ';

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
function postHtml(): string {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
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
<body>
<aside id="sidebar">
  <section id="tag-list"><div class="tag-list categorized-tag-list">${sidebarHtml()}</div></section>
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

/** What a scenario sets up before the script runs. */
export interface Scenario {
  /** The groups the post has in this browser already. */
  saved?: Groups;
  /** Other implications than Danbooru's, or none at all: it does not answer. */
  implications?: Record<string, string[]> | 'no answer';
  /** A second tab of the browser that has this page. */
  sameBrowserAs?: PostPage;
  /** A phone: touch, and no mouse to hover with. */
  isPhone?: boolean;
  /** The browser cannot read the groups. */
  cannotRead?: boolean;
}

/** A post page with the script running in it. */
export interface PostPage {
  readonly page: Page;
  readonly context: BrowserContext;
  /** The tag strings the form sent to Danbooru. */
  readonly sent: string[];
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
  /** The groups this browser has for the post, null when it has none. */
  groups(): Promise<Groups | null>;
  /** The messages on the screen. */
  toasts(): Promise<string[]>;
  /** The circle left of a tag in the sidebar. */
  circle(tag: string): Locator;
  /** Makes a group of the tag with the menu of its circle. */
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

/**
 * Runs in the page before its scripts: the values a userscript manager keeps,
 * with the script switched on.
 */
function gmStandIns() {
  const values: Record<string, unknown> = {grouping_tags_enabled: true};
  Object.assign(window, {
    GM_getValue: (key: string, fallback: unknown) =>
      key in values ? values[key] : fallback,
    GM_setValue: (key: string, value: unknown) => {
      values[key] = value;
    },
    GM_deleteValue: (key: string) => {
      delete values[key];
    },
  });
}

/** Reads or writes the post's row, as another tab of the browser would. */
function storeAccess(groups: Groups | undefined): Promise<Groups | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('GroupingTagsDB', 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore('post_tags', {keyPath: 'postId'});
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const transaction = request.result.transaction('post_tags', 'readwrite');
      const store = transaction.objectStore('post_tags');
      if (groups) {
        store.add({postId: 9000000, updatedAt: 1, isImported: false, groups});
      }
      // Not get(): a scenario may have broken it.
      const rows = store.getAll();
      transaction.oncomplete = () => {
        request.result.close();
        resolve(rows.result[0]?.groups ?? null);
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

/** Opens the post and runs the script in it. */
export async function openPost(
  browser: Browser,
  scenario: Scenario = {},
): Promise<PostPage> {
  const sent: string[] = [];
  const requests: string[] = [];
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
    if (url.href === POST_URL && request.method() === 'GET') {
      return route.fulfill({contentType: 'text/html', body: postHtml()});
    }
    if (url.href === POST_URL) {
      const form = new URLSearchParams(request.postData() ?? '');
      sent.push((form.get('post[tag_string]') ?? '').replace(/\r\n/g, '\n'));
      return route.fulfill({contentType: 'text/html', body: 'saved'});
    }
    requests.push(url.pathname);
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

  await page.addInitScript(gmStandIns);
  await page.goto(POST_URL, {waitUntil: 'domcontentloaded'});
  if (scenario.saved) await page.evaluate(storeAccess, scenario.saved);
  if (scenario.cannotRead) await page.evaluate(breakStore, 'get');
  await page.addScriptTag({content: readFileSync(BUNDLE, 'utf8')});
  // The circles come after the script read the groups.
  await page
    .locator(scenario.cannotRead ? '.grouping-tags-toast' : '.gt-ghost')
    .first()
    .waitFor({state: 'attached'});

  const box = page.locator('#post_tag_string');
  const post: PostPage = {
    page,
    context,
    sent,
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
    groups: () => page.evaluate(storeAccess, undefined),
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
    },
    breakSaving: () => page.evaluate(breakStore, 'put'),
    close: async () => {
      await page.close();
      if (!scenario.sameBrowserAs) await context.close();
    },
  };
  return post;
}
