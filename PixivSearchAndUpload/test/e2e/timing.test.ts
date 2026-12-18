import type {Browser} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {readTimings} from '../../src/timing';
import type {Timing} from '../../src/timing';
import {excerpt, thumbnails} from './fixtures';
import {launch, runUserscript} from './harness';
import {freshAccount, run, touchList} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

const DANBOORU = 'https://danbooru.donmai.us';
const SOURCE = 'https://www.pixiv.net/artworks/123';
const UPLOAD = 9;
const ASSET = 777;

/**
 * Danbooru's upload pages, in one body. On /uploads/new a stand-in for
 * FileUploadComponent (app/components/file_upload_component at bbd9f40)
 * sends the upload, checks it twice and goes on to the form; that page has
 * no form for the post, so the stand-in takes it away. /uploads/<id> is
 * UploadPostComponent's form, cut down as in sniped.test.ts.
 */
const UPLOAD_PAGES =
  '<div id="c-uploads"><div id="a-show">' +
  `<div class="upload-container" data-media-asset-id="${String(ASSET)}">` +
  '<form class="upload-form" action="/posts" method="post">' +
  `<input type="text" name="post[source]" id="post_source" value="${SOURCE}">` +
  '</form></div></div></div>' +
  '<script>' +
  "if (location.pathname === '/uploads/new') {" +
  "  document.querySelector('#c-uploads').remove();" +
  '  setTimeout(async () => {' +
  "    await fetch('/uploads.json', {method: 'POST'});" +
  '    for (const wait of [300, 300]) {' +
  '      await new Promise(resolve => setTimeout(resolve, wait));' +
  `      await fetch('/uploads/${String(UPLOAD)}.json');` +
  '    }' +
  `    location.replace('/uploads/${String(UPLOAD)}');` +
  '  }, 1200);' +
  '}' +
  '</script>';

/** The timings stored. */
function timingsOf(store: Readonly<Record<string, unknown>>): Timing[] {
  return readTimings(store['timings']);
}

describe('the measuring build', () => {
  it('records the tap on an upload button', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      600,
      1,
    );
    const session = await run(browser, touchList(html));
    const before = Date.now();
    await session.page.locator('.pdsu-upload').first().tap();
    const store = await session.page.evaluate(() => window.pdsuTest.store);
    const timings = timingsOf(store);
    expect(timings).toHaveLength(1);
    expect(timings[0]).toMatchObject({
      source: `https://www.pixiv.net/artworks/${ids[0] ?? ''}`,
      inFront: true,
      page: null,
      form: null,
    });
    expect(timings[0]?.tapAt).toBeGreaterThanOrEqual(before);
    expect(timings[0]?.tapAt).toBeLessThanOrEqual(Date.now());
    await session.close();
  });

  it("times Danbooru's upload page and its form from the browser's own timing, asking nothing", async () => {
    const tapAt = Date.now();
    const session = await run(browser, UPLOAD_PAGES, {
      origin: DANBOORU,
      path: `/uploads/new?url=${encodeURIComponent(SOURCE)}`,
      store: {
        ...freshAccount(),
        timings: JSON.stringify([
          {source: SOURCE, tapAt, inFront: true, page: null, form: null},
        ]),
      },
      responder: () => ({
        kind: 'reply',
        status: 200,
        body: JSON.stringify({id: ASSET}),
      }),
    });
    await session.page.waitForURL(`**/uploads/${String(UPLOAD)}`);
    await session.page.waitForLoadState('load');
    await runUserscript(session);
    await session.page.waitForTimeout(1_500);
    const store = await session.page.evaluate(() => window.pdsuTest.store);
    const [timing] = timingsOf(store);
    const page = timing?.page;
    const form = timing?.form;
    if (
      page === undefined ||
      page === null ||
      page.sentAt === null ||
      form === undefined ||
      form === null
    ) {
      throw new Error(`not timed: ${JSON.stringify(timing)}`);
    }
    expect(page.uploadId).toBe(String(UPLOAD));
    expect(page.polls).toBeGreaterThanOrEqual(1);
    expect(page.navAt).toBeGreaterThanOrEqual(tapAt);
    expect(page.htmlAt).toBeGreaterThanOrEqual(page.navAt);
    expect(page.sentAt - page.navAt).toBeGreaterThan(1_000);
    expect(form.navAt).toBeGreaterThan(page.sentAt);
    expect(form.readyAt).toBeGreaterThanOrEqual(form.navAt);
    expect(form.loadAt).toBeGreaterThanOrEqual(form.readyAt);
    expect(form.assets).toBe(false);
    // The one request is the snipe watch's, on the form.
    expect(
      session.requests.filter(r => !r.url.includes('/media_assets/')),
    ).toEqual([]);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('lists the timings from the menu', async () => {
    const tapAt = Date.now() - 60_000;
    const {html} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      600,
      1,
    );
    const session = await run(browser, touchList(html), {
      store: {
        ...freshAccount(),
        timings: JSON.stringify([
          {
            source: SOURCE,
            tapAt,
            inFront: true,
            page: {
              navAt: tapAt + 400,
              htmlAt: tapAt + 700,
              sentAt: tapAt + 1_300,
              doneAt: tapAt + 4_400,
              polls: 3,
              uploadId: '9',
            },
            form: {
              navAt: tapAt + 5_000,
              readyAt: tapAt + 5_700,
              loadAt: tapAt + 6_500,
              assets: false,
            },
          },
        ]),
      },
    });
    expect(await session.page.evaluate(() => window.pdsuTest.menu.at(-1))).toBe(
      'Upload timings',
    );
    await session.page.evaluate(() => {
      window.pdsuTest.choose('Upload timings');
    });
    const text = await session.page.locator('.pdsu-legend').innerText();
    expect(text).toContain('Sent from pixiv: about 0.9 s less (1 upload)');
    expect(text).toContain(
      'work: tab 0.4 · page until sent 0.9 · Danbooru 3.7 · form 0.7 (picture 1.5) · total 5.7 s',
    );
    await session.page.locator('.pdsu-legend').click();
    expect(await session.page.locator('.pdsu-legend').count()).toBe(0);
    await session.close();
  });
});
