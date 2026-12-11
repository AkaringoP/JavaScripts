// Measures what the userscript costs a page, next to the script it replaces
// (Pixiv Image Searches and Stuff (Mod), when this checkout has it): the same
// pages built from the markup excerpts, the same Danbooru stand-in, the same
// CPU throttle, and the browser's own counters for script, layout and style
// time. "npm run perf"; see the README for how to read the table.
//
//   PDSU_PERF_SIZES=100,600    thumbnails per page (default 100,600,1500)
//   PDSU_PERF_LAYOUTS=touch    layouts, by the start of their name
//   PDSU_PERF_SUBJECTS=new     scripts: new, mod, base, none (the page alone)
//   PDSU_PERF_BASE=<file>      an earlier build of the userscript, as "base"
//   PDSU_PERF_OUT=<file>       also writes the tables there
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import type {Browser, CDPSession, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, it} from 'vitest';

import {answerDanbooru, pixivPost, pixivSource} from '../e2e/danbooru-stub';
import type {StubPost} from '../e2e/danbooru-stub';
import {
  dateOf,
  excerpt,
  renderNode,
  thumbnails,
  withArtworkId,
} from '../e2e/fixtures';
import type {FixtureNode} from '../e2e/fixtures';
import {CHROME_PC, launch, openPixiv, runUserscript} from '../e2e/harness';
import type {Profile, Session} from '../e2e/harness';
import {
  SHOWN,
  VIEWS,
  freshAccount,
  nextGrid,
  pcList,
  touchList,
} from '../e2e/pages';

/** How much slower than this machine the page's CPU runs. */
const CPU_THROTTLE = 4;
/** How long a script gets to settle after it starts. */
const SETTLE_MS = 6_000;
/** How long each of the idle, scroll and growth phases lasts. */
const PHASE_MS = 10_000;
/** The first artwork ID of a page; more follow one by one. */
const FIRST_ID = 300_000_000;

/** The script this one replaces, as kept in the same repository. */
const MOD_PATH = fileURLToPath(
  new URL(
    '../../../ExternalScripts/Pixiv_Image_Searches_and_Stuff.user.js',
    import.meta.url,
  ),
);

/** A script to measure. */
interface Subject {
  readonly name: string;
  /** Starts it in the page. */
  readonly start: (session: Session) => Promise<void>;
  /** An expression that runs one of its periodic passes, awaited. */
  readonly pass: string;
}

/**
 * Keeps the poll of the new script callable: its interval of 2 s is the one
 * thing it does without being asked.
 */
const POLL_PROBE = `(() => {
  const polls = [];
  const original = window.setInterval;
  window.setInterval = (handler, delay, ...rest) => {
    if (delay === 2000) {
      polls.push(handler);
    }
    return original(handler, delay, ...rest);
  };
  window.pdsuPoll = () => {
    for (const poll of polls) {
      poll();
    }
  };
})()`;

/** An earlier build to measure next to this one, if one was named. */
const BASE_PATH = process.env['PDSU_PERF_BASE'] ?? '';

const SUBJECTS: readonly Subject[] = [
  {
    name: 'new',
    start: async session => {
      await session.page.evaluate(POLL_PROBE);
      await runUserscript(session);
    },
    pass: 'window.pdsuPoll()',
  },
  ...(BASE_PATH === ''
    ? []
    : [
        {
          name: 'base',
          start: async (session: Session): Promise<void> => {
            await session.page.evaluate(POLL_PROBE);
            await session.page.evaluate(readFileSync(BASE_PATH, 'utf8'));
          },
          pass: 'window.pdsuPoll()',
        },
      ]),
  ...(existsSync(MOD_PATH)
    ? [
        {
          name: 'mod',
          start: async (session: Session): Promise<void> => {
            await session.page.evaluate(readFileSync(MOD_PATH, 'utf8'));
          },
          // What its interval of 1 s runs.
          pass: '(async () => { await processThumbs(); await processMainArtwork(); })()',
        },
      ]
    : []),
  // What the page costs by itself: the rest is read against it.
  {name: 'none', start: async () => Promise.resolve(), pass: 'undefined'},
];

/** A kind of page to measure on. */
interface Layout {
  readonly name: string;
  readonly path: string;
  /** The thumbnail the page is made of. */
  readonly cell: FixtureNode;
  /** The page around the thumbnails' markup. */
  readonly wrap: (cells: string) => string;
  /** Where more thumbnails are appended, as the list grows. */
  readonly list: string;
  /**
   * A desktop's page: measured on the desktop the captures were made on,
   * with the desktop pages switched on. A phone's otherwise.
   */
  readonly desktop?: Profile;
}

const TOUCH_CELL = excerpt('touch-list', 'one page, no badge');

const LAYOUTS: readonly Layout[] = [
  {
    name: 'touch list (following feed)',
    path: '/bookmark_new_illust.php',
    cell: TOUCH_CELL,
    wrap: touchList,
    list: '.works-grid-list span',
  },
  {
    name: 'next grid (tag search)',
    path: '/tags/s1/artworks',
    cell: excerpt('next-grid', 'one page, no badge'),
    wrap: nextGrid,
    list: 'body > div',
  },
  {
    name: 'artwork page with related works',
    path: '/artworks/299999999',
    cell: TOUCH_CELL,
    wrap: cells =>
      renderNode(withArtworkId(VIEWS.multi, SHOWN, '299999999')) +
      touchList(cells),
    list: '.works-grid-list span',
  },
  {
    name: 'desktop following feed',
    path: '/bookmark_new_illust.php',
    cell: excerpt('pc-list', 'following: one page, no badge'),
    wrap: pcList,
    list: 'body > ul',
    desktop: CHROME_PC,
  },
  {
    name: 'desktop tag search',
    path: '/tags/s1/artworks',
    cell: excerpt('pc-tags', 'tag search: one page, no badge'),
    wrap: pcList,
    list: 'body > ul',
    desktop: CHROME_PC,
  },
];

/** The numbers of one run. Times are milliseconds of the throttled CPU. */
interface Row {
  readonly subject: string;
  readonly layout: string;
  readonly thumbnails: number;
  /** Script + layout + style time from the start until settled. */
  readonly start: number;
  /** The same per second, with nothing happening. */
  readonly idlePerSecond: number;
  /** One periodic pass, settled. */
  readonly pass: number;
  /** Per second, while scrolling down smoothly at 2,000 px a second. */
  readonly scrollPerSecond: number;
  /**
   * All the main thread did per second of that scroll, the browser's own
   * work included (painting, and what observers make it compute): 1,000
   * means it had no time left.
   */
  readonly scrollBusyPerSecond: number;
  /** Per second, while 60 thumbnails a second are appended. */
  readonly growthPerSecond: number;
  /** One periodic pass once every thumbnail was scrolled past. */
  readonly passAfterAll: number;
  readonly requestsAtStart: number;
  readonly requestsAfterAll: number;
  readonly bytesAfterAll: number;
  /** Megabytes of JavaScript heap, after a collection. */
  readonly heapMb: number;
  readonly animations: number;
  readonly layers: number;
}

const rows: Row[] = [];
/** Errors the pages logged, for the end of the report. */
const notes: string[] = [];
let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
  const columns: readonly (keyof Row)[] = [
    'subject',
    'thumbnails',
    'start',
    'idlePerSecond',
    'pass',
    'scrollPerSecond',
    'scrollBusyPerSecond',
    'growthPerSecond',
    'passAfterAll',
    'requestsAtStart',
    'requestsAfterAll',
    'bytesAfterAll',
    'heapMb',
    'animations',
    'layers',
  ];
  const report = [...new Set(rows.map(row => row.layout))]
    .flatMap(layout => [
      `\n### ${layout} (CPU x${String(CPU_THROTTLE)})\n`,
      `| ${columns.join(' | ')} |`,
      `|${columns.map(() => ' ---: ').join('|')}|`,
      ...rows
        .filter(row => row.layout === layout)
        .map(row => `| ${columns.map(c => String(row[c])).join(' | ')} |`),
    ])
    .concat(notes)
    .join('\n');
  // The runner shows a passing run's console output nowhere.
  process.stdout.write(`${report}\n`);
  const out = process.env['PDSU_PERF_OUT'];
  if (out !== undefined && out !== '') {
    writeFileSync(out, `${report}\n`);
  }
});

/** The page's counters, by name. Durations are in seconds. */
async function counters(client: CDPSession): Promise<Map<string, number>> {
  const {metrics} = await client.send('Performance.getMetrics');
  return new Map(metrics.map(metric => [metric.name, metric.value]));
}

/** Milliseconds of script, layout and style work between two readings. */
function cost(
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
): number {
  const seconds = ['ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration']
    .map(name => (after.get(name) ?? 0) - (before.get(name) ?? 0))
    .reduce((sum, value) => sum + value, 0);
  return Math.round(seconds * 10_000) / 10;
}

/** Milliseconds the main thread was busy between two readings. */
function busy(
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
): number {
  const name = 'TaskDuration';
  return ((after.get(name) ?? 0) - (before.get(name) ?? 0)) * 1_000;
}

/** Rounds to one decimal. */
function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Scrolls down smoothly, a little every frame, at 2,000 px a second for
 * PHASE_MS: three screens a second, as a steady fling does.
 */
async function scroll(page: Page): Promise<void> {
  await page.evaluate(async ms => {
    const from = performance.now();
    const top = window.scrollY;
    await new Promise<void>(resolve => {
      const step = (): void => {
        const elapsed = performance.now() - from;
        window.scrollTo(0, top + elapsed * 2);
        if (elapsed < ms) {
          requestAnimationFrame(step);
        } else {
          resolve();
        }
      };
      requestAnimationFrame(step);
    });
  }, PHASE_MS);
}

/** Scrolls past every thumbnail, a screen and a half at a time. */
async function scrollPastAll(page: Page): Promise<void> {
  await page.evaluate(async () => {
    window.scrollTo(0, 0);
    while (window.scrollY + window.innerHeight < document.body.scrollHeight) {
      window.scrollBy(0, window.innerHeight * 1.5);
      await new Promise(resolve => setTimeout(resolve, 450));
    }
  });
  await page.waitForTimeout(3_000);
}

/** Appends 30 thumbnails every half second for PHASE_MS. */
async function grow(page: Page, layout: Layout, from: number): Promise<void> {
  const steps = PHASE_MS / 500;
  for (let step = 0; step < steps; step += 1) {
    const {html} = thumbnails(layout.cell, from + step * 30, 30);
    await page.evaluate(
      ([selector, more]) => {
        document.querySelector(selector)?.insertAdjacentHTML('beforeend', more);
      },
      [layout.list, html] as const,
    );
    await page.waitForTimeout(500);
  }
}

/** One periodic pass of a script, averaged over 20. */
async function passCost(page: Page, subject: Subject): Promise<number> {
  return round(
    await page.evaluate<number>(`(async () => {
      const from = performance.now();
      for (let i = 0; i < 20; i += 1) {
        await ${subject.pass};
      }
      return (performance.now() - from) / 20;
    })()`),
  );
}

/**
 * The tags of a post, for scripts that ask for them: 450 bytes. The 200
 * newest posts from pixiv had 447 on average on 2026-11-30.
 */
const TAG_STRING = Array.from(Array(45).keys(), i => `tag_${String(i)}xx`)
  .join(' ')
  .slice(0, 450);

/** Every third artwork is on Danbooru, in the version the page shows. */
function postsFor(layout: Layout, count: number): StubPost[] {
  const date = dateOf(layout.cell) ?? '2000/01/01/00/00/00';
  return Array.from(Array(Math.ceil(count / 3)).keys(), i => {
    const id = FIRST_ID + i * 3;
    return {
      ...pixivPost(i + 1, id, 0, {source: pixivSource(id, 0, date)}),
      // Fields only the Mod asks for.
      tag_string: TAG_STRING,
      rating: 's',
      score: 10,
    };
  });
}

/** Measures a script on a page of `count` thumbnails. */
async function measure(
  subject: Subject,
  layout: Layout,
  count: number,
): Promise<Row> {
  // The list may grow by 600 during the run.
  const posts = postsFor(layout, count + 600);
  let bytes = 0;
  const session = await openPixiv(browser, {
    path: layout.path,
    body: layout.wrap(thumbnails(layout.cell, FIRST_ID, count).html),
    ...(layout.desktop === undefined ? {} : {profile: layout.desktop}),
    store:
      layout.desktop === undefined
        ? freshAccount()
        : {...freshAccount(), desktopPages: true},
    responder: request => {
      const answer = answerDanbooru(request.url, {posts});
      bytes += answer.body.length;
      return {kind: 'reply', ...answer};
    },
  });
  const {page} = session;
  const client = await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  let layers = 0;
  client.on('LayerTree.layerTreeDidChange', event => {
    layers = event.layers?.length ?? layers;
  });
  await client.send('LayerTree.enable');
  await client.send('Emulation.setCPUThrottlingRate', {rate: CPU_THROTTLE});

  const atStart = await counters(client);
  await subject.start(session);
  await page.waitForTimeout(SETTLE_MS);
  const settled = await counters(client);
  const requestsAtStart = session.requests.length;

  await page.waitForTimeout(PHASE_MS);
  const idled = await counters(client);
  const pass = await passCost(page, subject);
  const animations = await page.evaluate(() => document.getAnimations().length);
  const layersSettled = layers;

  const beforeScroll = await counters(client);
  await scroll(page);
  const scrolled = await counters(client);

  await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
  });
  await page.waitForTimeout(1_500);
  const beforeGrowth = await counters(client);
  await grow(page, layout, FIRST_ID + count);
  const grown = await counters(client);

  await scrollPastAll(page);
  const passAfterAll = await passCost(page, subject);
  await client.send('HeapProfiler.collectGarbage');
  const heap = (await counters(client)).get('JSHeapUsedSize') ?? 0;
  const row: Row = {
    subject: subject.name,
    layout: layout.name,
    thumbnails: count,
    start: cost(atStart, settled),
    idlePerSecond: round(cost(settled, idled) / (PHASE_MS / 1_000)),
    pass,
    scrollPerSecond: round(cost(beforeScroll, scrolled) / (PHASE_MS / 1_000)),
    scrollBusyPerSecond: Math.round(
      busy(beforeScroll, scrolled) / (PHASE_MS / 1_000),
    ),
    growthPerSecond: round(cost(beforeGrowth, grown) / (PHASE_MS / 1_000)),
    passAfterAll,
    requestsAtStart,
    requestsAfterAll: session.requests.length,
    bytesAfterAll: bytes,
    heapMb: round(heap / 1_048_576),
    animations,
    layers: layersSettled,
  };
  if (session.errors.length > 0) {
    notes.push(`${subject.name}: ${session.errors.slice(0, 3).join(' / ')}`);
  }
  await session.close();
  return row;
}

/** The values of a list setting, or the default when it is not set. */
function setting(name: string): readonly string[] | null {
  const value = process.env[name];
  return value === undefined || value === '' ? null : value.split(',');
}

const sizes = (setting('PDSU_PERF_SIZES') ?? ['100', '600', '1500']).map(
  Number,
);
const layoutNames = setting('PDSU_PERF_LAYOUTS');
const subjectNames = setting('PDSU_PERF_SUBJECTS');
const runs = LAYOUTS.filter(
  layout => layoutNames?.some(name => layout.name.startsWith(name)) ?? true,
).flatMap(layout =>
  sizes.flatMap(count =>
    SUBJECTS.filter(
      subject => subjectNames?.includes(subject.name) ?? true,
    ).map(subject => ({
      title: `${subject.name}, ${layout.name}, ${String(count)}`,
      subject,
      layout,
      count,
    })),
  ),
);

describe('cost', () => {
  it.each(runs)('$title', async ({subject, layout, count}) => {
    rows.push(await measure(subject, layout, count));
  });
});
