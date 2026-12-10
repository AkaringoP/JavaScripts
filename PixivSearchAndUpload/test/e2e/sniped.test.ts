import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {FIREFOX_DESKTOP, launch} from './harness';
import type {Session, StubReply} from './harness';
import {freshAccount, run, setShown} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

const DANBOORU = 'https://danbooru.donmai.us';
/** The original of an artwork's page, as Danbooru fills an upload's source in. */
const FROM_PIXIV =
  'https://i.pximg.net/img-original/img/2024/05/06/07/08/09/123_p0.png';
/** The media asset the page is about to post. */
const ASSET = 777;

/**
 * Danbooru's page for posting one uploaded file, cut down to what the script
 * reads. The structure is UploadPostComponent's in the Danbooru source
 * (app/components/upload_post_component/upload_post_component.html.erb at
 * bbd9f40): the container names the media asset, and the form, which is
 * the post's, holds its source.
 */
function uploadPage(source: string): string {
  return (
    '<div id="c-uploads"><div id="a-show">' +
    `<div class="upload-container" data-media-asset-id="${String(ASSET)}">` +
    '<div class="upload-edit-container">' +
    '<form id="form" class="upload-form" action="/posts" method="post">' +
    `<input type="hidden" name="media_asset_id" value="${String(ASSET)}">` +
    `<input type="text" name="post[source]" id="post_source" value="${source}">` +
    '<input type="submit" value="Post">' +
    '</form></div></div></div></div>'
  );
}

/** A Danbooru whose media asset may become a post, and what it was asked. */
function danbooru(): {
  post: number | null;
  readonly answer: () => StubReply;
} {
  const site = {
    post: null as number | null,
    answer: (): StubReply => ({
      kind: 'reply',
      status: 200,
      body: JSON.stringify(
        site.post === null ? {id: ASSET} : {id: ASSET, post: {id: site.post}},
      ),
    }),
  };
  return site;
}

/** Opens the upload page of a file from `source` and runs the script. */
async function open(
  source: string,
  site: {readonly answer: () => StubReply},
  options: {clock?: boolean; desktop?: boolean; desktopPages?: boolean} = {},
): Promise<Session> {
  return run(browser, uploadPage(source), {
    origin: DANBOORU,
    path: '/uploads/4321',
    responder: site.answer,
    clock: options.clock ?? false,
    ...(options.desktop === true ? {profile: FIREFOX_DESKTOP} : {}),
    ...(options.desktopPages === true
      ? {store: {...freshAccount(), desktopPages: true}}
      : {}),
  });
}

/** The toast shown, if one is. */
async function toast(
  page: Page,
): Promise<{text: string; href: string | null} | null> {
  return page.evaluate(() => {
    const element = document.querySelector('.pdsu-toast[data-shown]');
    return element === null
      ? null
      : {
          text: element.firstChild?.textContent ?? '',
          href: element.getAttribute('href'),
        };
  });
}

describe("on Danbooru's upload page, for a file from pixiv", () => {
  it('tells when someone else posts the file while the form is open', async () => {
    const site = danbooru();
    const session = await open(FROM_PIXIV, site);
    expect(session.requests.map(request => request.url)).toEqual([
      `${DANBOORU}/media_assets/777.json?only=id,post[id]`,
    ]);
    expect(await toast(session.page)).toBeNull();
    site.post = 9001;
    await session.page.waitForTimeout(2500);
    expect(await toast(session.page)).toEqual({
      text: 'Sniped just now: post #9001',
      href: `${DANBOORU}/posts/9001`,
    });
    // Told once, and nothing more is asked.
    const asked = session.requests.length;
    await session.page.waitForTimeout(2500);
    expect(session.requests).toHaveLength(asked);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('keeps telling until the toast is tapped, which opens the post', async () => {
    const site = danbooru();
    const session = await open(FROM_PIXIV, site, {clock: true});
    site.post = 9002;
    await session.page.clock.runFor(2_100);
    await session.page.waitForTimeout(300);
    expect((await toast(session.page))?.text).toBe(
      'Sniped just now: post #9002',
    );
    // Other toasts go after 8 s.
    await session.page.clock.runFor(60_000);
    expect(await toast(session.page)).not.toBeNull();
    await session.page.locator('.pdsu-toast').tap({position: {x: 20, y: 10}});
    expect(await toast(session.page)).toBeNull();
    expect(
      await session.page.evaluate(() => [...window.pdsuTest.opened]),
    ).toEqual([`${DANBOORU}/posts/9002`]);
    await session.close();
  });

  it('goes away by its cross, without opening the post', async () => {
    const site = danbooru();
    const session = await open(FROM_PIXIV, site);
    site.post = 9003;
    await session.page.waitForTimeout(2500);
    await session.page.locator('.pdsu-toast-close').tap();
    expect(await toast(session.page)).toBeNull();
    expect(
      await session.page.evaluate(() => [...window.pdsuTest.opened]),
    ).toEqual([]);
    await session.close();
  });

  it('says nothing of a file that was a post already when the form opened', async () => {
    const site = danbooru();
    site.post = 9004;
    const session = await open(FROM_PIXIV, site);
    await session.page.waitForTimeout(2500);
    expect(await toast(session.page)).toBeNull();
    expect(session.requests).toHaveLength(1);
    await session.close();
  });

  it('says nothing of the post the user makes', async () => {
    const site = danbooru();
    const session = await open(FROM_PIXIV, site);
    await session.page.evaluate(() => {
      // The page stays, to see what the script does next.
      document.addEventListener('submit', event => {
        event.preventDefault();
      });
      document.querySelector<HTMLFormElement>('.upload-form')?.requestSubmit();
    });
    site.post = 9005;
    await session.page.waitForTimeout(2500);
    expect(await toast(session.page)).toBeNull();
    expect(session.requests).toHaveLength(1);
    await session.close();
  });

  it('asks nothing while the tab is hidden, and goes on when it is shown', async () => {
    const site = danbooru();
    const session = await open(FROM_PIXIV, site);
    await setShown(session.page, false);
    site.post = 9006;
    await session.page.waitForTimeout(4500);
    expect(session.requests).toHaveLength(1);
    expect(await toast(session.page)).toBeNull();
    await setShown(session.page, true);
    await session.page.waitForTimeout(500);
    expect((await toast(session.page))?.text).toBe(
      'Sniped just now: post #9006',
    );
    await session.close();
  });

  it('hides the notice Upload To Danbooru gives of the same', async () => {
    const site = danbooru();
    const session = await open(FROM_PIXIV, site);
    const display = await session.page.evaluate(() => {
      const theirs = document.createElement('div');
      theirs.className = 'ex-utb-posted-toast';
      theirs.textContent = 'Sniped just now: post #1';
      document.body.append(theirs);
      return getComputedStyle(theirs).display;
    });
    expect(display).toBe('none');
    await session.close();
  });
});

describe("on Danbooru's upload page, otherwise", () => {
  it.each([
    {name: 'a file from X', source: 'https://x.com/someone/status/123'},
    {name: 'a file without a source', source: ''},
  ])(
    'leaves $name to others: nothing asked, nothing added',
    async ({source}) => {
      const site = danbooru();
      const session = await open(source, site);
      site.post = 9007;
      await session.page.waitForTimeout(2500);
      expect(session.requests).toEqual([]);
      expect(await session.page.locator('head > style').count()).toBe(0);
      expect(await toast(session.page)).toBeNull();
      await session.close();
    },
  );

  it('does nothing where the page posts no single file', async () => {
    const site = danbooru();
    const session = await run(browser, '<div id="c-uploads"></div>', {
      origin: DANBOORU,
      path: '/uploads/4321',
      responder: site.answer,
    });
    await session.page.waitForTimeout(2500);
    expect(session.requests).toEqual([]);
    await session.close();
  });

  it('asks nothing where the media asset is not named by a number', async () => {
    // The number goes into the address asked for: nothing else may.
    const site = danbooru();
    const session = await run(
      browser,
      uploadPage(FROM_PIXIV).replace(
        `data-media-asset-id="${String(ASSET)}"`,
        'data-media-asset-id="../profile"',
      ),
      {origin: DANBOORU, path: '/uploads/4321', responder: site.answer},
    );
    await session.page.waitForTimeout(2500);
    expect(session.requests).toEqual([]);
    await session.close();
  });

  it('tells on a desktop too once the desktop pages are switched on', async () => {
    const site = danbooru();
    const session = await open(FROM_PIXIV, site, {
      desktop: true,
      desktopPages: true,
    });
    site.post = 9009;
    await session.page.waitForTimeout(2500);
    expect((await toast(session.page))?.text).toBe(
      'Sniped just now: post #9009',
    );
    // The upload page has no menu, on a desktop either.
    expect(await session.page.evaluate(() => window.pdsuTest.menu)).toEqual([]);
    await session.close();
  });

  it('does nothing on a desktop', async () => {
    const site = danbooru();
    const session = await open(FROM_PIXIV, site, {desktop: true});
    site.post = 9008;
    await session.page.waitForTimeout(2500);
    expect(session.requests).toEqual([]);
    expect(await toast(session.page)).toBeNull();
    await session.close();
  });

  it('adds no menu and reads no settings of pixiv there', async () => {
    const site = danbooru();
    const session = await open(FROM_PIXIV, site);
    expect(await session.page.evaluate(() => window.pdsuTest.menu)).toEqual([]);
    await session.close();
  });
});
