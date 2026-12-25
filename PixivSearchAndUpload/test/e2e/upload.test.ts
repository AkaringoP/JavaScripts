import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {
  dateOf,
  excerpt,
  renderNode,
  thumbnails,
  withArtworkId,
} from './fixtures';
import type {FixtureNode} from './fixtures';
import {FIREFOX_DESKTOP, launch, openPixiv, runUserscript} from './harness';
import type {StubReply} from './harness';
import {
  LAYOUTS,
  SHOWN,
  VIEWS,
  artworkPage,
  closeZoom,
  freshAccount,
  askedIds,
  openZoom,
  pagesViewer,
  postsOf,
  run,
  shownDate,
  touchList,
  zoomViewer,
} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

const DANBOORU = 'https://danbooru.donmai.us/';

/** The address that uploads a whole artwork. */
function wholeWork(id: string): string {
  const url = new URL('uploads/new', DANBOORU);
  url.searchParams.set('url', `https://www.pixiv.net/artworks/${id}`);
  return url.href;
}

/** The address that uploads one picture of an artwork. */
function onePicture(id: string, picture: string): string {
  const url = new URL('uploads/new', DANBOORU);
  url.searchParams.set('url', picture);
  url.searchParams.set('ref', `https://www.pixiv.net/artworks/${id}`);
  return url.href;
}

/**
 * What each image button shows with a finger on it, in page order: a button
 * has its address from the moment it is touched.
 */
async function buttons(page: Page): Promise<
  {
    href: string | null;
    posted: boolean;
    picture: string | null;
    original: string | null;
  }[]
> {
  return page.$$eval('.pdsu-upload', found =>
    found.map(button => {
      const img = button.parentElement?.querySelector('img');
      return {
        href: button.dispatchEvent(new PointerEvent('pointerdown'))
          ? button.getAttribute('href')
          : null,
        posted: button.hasAttribute('data-posted'),
        picture: img?.getAttribute('src') ?? null,
        original: img?.getAttribute('data-big') ?? null,
      };
    }),
  );
}

/** The addresses the script opened in new tabs. */
async function opened(page: Page): Promise<string[]> {
  return page.evaluate(() => [...window.pdsuTest.opened]);
}

describe('the upload buttons of list thumbnails', () => {
  it.each(LAYOUTS)(
    'sit in the top-left corner and upload the whole work: $name',
    async layout => {
      const session = await run(browser, layout.body);
      const problems = await session.page.evaluate(() => {
        const found: string[] = [];
        for (const cell of document.querySelectorAll('[data-pdsu-artwork]')) {
          const own = cell.querySelectorAll(':scope > .pdsu-upload');
          const box = cell.getBoundingClientRect();
          const button = own[0]?.getBoundingClientRect();
          if (own.length !== 1 || button === undefined) {
            found.push(`${String(own.length)} buttons`);
            continue;
          }
          if (button.left - box.left > 6 || button.top - box.top > 6) {
            found.push('not in the top-left corner');
          }
          if (button.width < 40 || button.height < 40) {
            found.push('a touch target under 40px');
          }
          if (button.right > box.right || button.bottom > box.bottom) {
            found.push('outside the thumbnail');
          }
        }
        return found;
      });
      expect(problems).toEqual([]);
      const hrefs = (await buttons(session.page)).map(b => b.href);
      expect(hrefs).toEqual(layout.ids.map(wholeWork));
      expect(session.errors).toEqual([]);
      await session.close();
    },
  );

  it('open the upload in a new tab, once per 1.5 s, and not the artwork', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      600,
      2,
    );
    const session = await run(browser, touchList(html));
    const before = session.page.url();
    // pixiv's apps follow taps with listeners above the thumbnail (React
    // listens at its root).
    await session.page.evaluate(() => {
      document.body.addEventListener('click', () => {
        document.body.dataset['routed'] = 'yes';
      });
    });
    const button = session.page.locator('.pdsu-upload').first();
    await button.tap();
    await button.tap();
    expect(await opened(session.page)).toEqual([wholeWork(ids[0] ?? '')]);
    await session.page.waitForTimeout(1600);
    await button.tap();
    expect(await opened(session.page)).toHaveLength(2);
    // The tap reaches neither the thumbnail's link nor the button's own: the
    // manager opens the tab.
    expect(session.page.url()).toBe(before);
    expect(
      await session.page.evaluate(() => document.body.dataset['routed']),
    ).toBeUndefined();
    expect(session.page.context().pages()).toHaveLength(1);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it("act on the user's tap only, and open their own address whatever the page writes on them", async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      610,
      2,
    );
    const session = await run(browser, touchList(html));
    const before = session.page.url();
    await session.page.locator('.pdsu-upload').first().waitFor();
    // A script of the page's, or of another extension, writes its own
    // address on a button and clicks it.
    await session.page.evaluate(() => {
      const button = document.querySelector<HTMLAnchorElement>('.pdsu-upload');
      if (button !== null) {
        button.dataset['url'] = 'https://elsewhere.example/a';
        button.dataset['artwork'] = '1';
        button.href = 'https://elsewhere.example/b';
        button.dispatchEvent(
          new MouseEvent('click', {bubbles: true, cancelable: true}),
        );
        button.click();
      }
    });
    expect(await opened(session.page)).toEqual([]);
    expect(session.page.url()).toBe(before);
    expect(session.page.context().pages()).toHaveLength(1);
    // The user's tap opens the upload of the button's artwork.
    await session.page.locator('.pdsu-upload').first().tap();
    expect(await opened(session.page)).toEqual([wholeWork(ids[0] ?? '')]);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('become links when a finger comes down, in time for a long press', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      640,
      3,
    );
    const session = await run(browser, touchList(html));
    const all = session.page.locator('.pdsu-upload');
    const links = session.page.locator('.pdsu-upload[href]');
    // Chromium follows every link of a page across the screen: buttons that
    // are links cost a long list as much again as pixiv's own links do.
    expect(await all.count()).toBe(3);
    expect(await links.count()).toBe(0);
    // Without an address an "a" is no link to a screen reader: it is told.
    expect(await all.first().getAttribute('role')).toBe('link');
    const box = await all.nth(1).boundingBox();
    const client = await session.page.context().newCDPSession(session.page);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{x: (box?.x ?? 0) + 20, y: (box?.y ?? 0) + 20}],
    });
    expect(await all.nth(1).getAttribute('href')).toBe(wholeWork(ids[1] ?? ''));
    expect(await links.count()).toBe(1);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchCancel',
      touchPoints: [],
    });
    expect(await opened(session.page)).toEqual([]);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('upload the work their thumbnail comes to show, touched before or not', async () => {
    const {html} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      650,
      2,
    );
    const session = await run(browser, touchList(html));
    const all = session.page.locator('.pdsu-upload');
    await all.first().dispatchEvent('pointerdown');
    expect(await all.first().getAttribute('href')).toBe(wholeWork('650'));
    await session.page.evaluate(() => {
      for (const link of document.querySelectorAll('a.thumbnail-link')) {
        const href = link.getAttribute('href') ?? '';
        link.setAttribute('href', href.replace('/artworks/', '/artworks/9'));
      }
    });
    await session.page.waitForFunction(
      () =>
        document
          .querySelector('.pdsu-upload')
          ?.getAttribute('href')
          ?.includes('9650') === true,
    );
    // The one that was a link is one to the new work; the other is still
    // none, and uploads the new work as well.
    expect(await all.first().getAttribute('href')).toBe(wholeWork('9650'));
    expect(await all.nth(1).getAttribute('href')).toBeNull();
    await all.nth(1).tap();
    expect(await opened(session.page)).toEqual([wholeWork('9651')]);
    await session.close();
  });

  it('keep their look under a finger: no hand and no growing, which are for a mouse', async () => {
    const one = excerpt('touch-list', 'one page, no badge');
    const {html} = thumbnails(one, 610, 1);
    const session = await run(browser, touchList(html));
    const button = session.page.locator('.pdsu-upload').first();
    await button.hover();
    await session.page.waitForTimeout(300);
    expect(
      await button.evaluate(element => [
        getComputedStyle(element).cursor,
        getComputedStyle(element.querySelector('svg') ?? element).transform,
      ]),
    ).toEqual(['auto', 'none']);
    await session.close();
  });

  it('show a ring when the work is on Danbooru', async () => {
    const one = excerpt('touch-list', 'one page, no badge');
    const {html} = thumbnails(one, 610, 2);
    const source = pixivSource(611, 0, dateOf(one) ?? '');
    const session = await run(browser, touchList(html), {
      posts: [pixivPost(1, 611, 0, {source})],
    });
    expect((await buttons(session.page)).map(b => b.posted)).toEqual([
      false,
      true,
    ]);
    // On a list the bar shows the state: the button has the ring of a
    // posted work and no other.
    expect(await session.page.locator('.pdsu-upload[data-state]').count()).toBe(
      0,
    );
    await session.close();
  });
});

describe('the upload buttons of an artwork page', () => {
  it('upload the picture shown of a work of one page', async () => {
    const {body, path} = artworkPage(VIEWS.single, 620);
    const session = await run(browser, body, {path, posts: postsOf(620, [0])});
    const [button, ...rest] = await buttons(session.page);
    expect(rest).toEqual([]);
    expect(button?.posted).toBe(true);
    expect(button?.href).toBe(onePicture('620', button?.picture ?? ''));
    expect(button?.picture).toContain('/620_p0_');
    const inside = await session.page.evaluate(
      () => document.querySelector('.work-main-image > .pdsu-upload') !== null,
    );
    expect(inside).toBe(true);
    await session.close();
  });

  it.each([
    [[0], false],
    [[1, 3], false],
    [[0, 1, 2, 3], true],
  ] as const)(
    'upload the whole work from the picture shown of a work of several pages, before "See all" (posted: %j)',
    async (pages, posted) => {
      const {body, path} = artworkPage(VIEWS.multi, 621);
      const session = await run(browser, body, {
        path,
        posts: postsOf(621, pages),
      });
      const [button, ...rest] = await buttons(session.page);
      expect(rest).toEqual([]);
      expect(button?.picture).toContain('/621_p0_');
      expect(button?.href).toBe(wholeWork('621'));
      // The ring is for the whole work: every page posted.
      expect(button?.posted).toBe(posted);
      await session.close();
    },
  );

  it('sit in the corner of each page after "See all", whatever room the page leaves under its picture', async () => {
    // A page lays its picture out inline, on a line, so the page's box could
    // be a few pixels taller than the picture. In the captures they match.
    const view = artworkPage(VIEWS.expanded, 624);
    const body = view.body.replace(
      /(<div [^>]*class="manga-page[^"]*"[^>]*style="[^"]*height:)378px/g,
      '$1382px',
    );
    expect(body.match(/height:382px/g)).toHaveLength(4);
    const session = await run(browser, body, {
      path: view.path,
      posts: postsOf(624, [0]),
    });
    const placed = await session.page.$$eval('.manga-page', cells =>
      cells.map(cell => {
        const box = cell.getBoundingClientRect();
        const button = cell.querySelector(':scope > .pdsu-upload');
        const strip = cell.querySelector(':scope > .pdsu-strip');
        const at = (element: Element | null): number[] | null => {
          if (element === null) {
            return null;
          }
          const r = element.getBoundingClientRect();
          return [
            Math.round(r.left - box.left),
            Math.round(r.top - box.top),
            Math.round(box.right - r.right),
            Math.round(box.bottom - r.bottom),
          ];
        };
        return {button: at(button), strip: at(strip)};
      }),
    );
    expect(placed).toHaveLength(4);
    for (const {button, strip} of placed) {
      // Top-left corner, and along the whole bottom edge.
      expect(button?.slice(0, 2)).toEqual([0, 0]);
      expect(strip === null ? null : [strip[0], strip[2], strip[3]]).toEqual([
        0, 0, 0,
      ]);
    }
    expect(session.errors).toEqual([]);
    await session.close();
  });

  describe('with Upload To Danbooru running too, as on the phone', () => {
    /** The pages as the phone showed them: links to "#big_<page>". */
    const PHONE_PAGES = excerpt(
      'touch-artwork-pages-utb',
      "the pages, with Upload To Danbooru's buttons in their links",
    );
    /** Whether a node is one of Upload To Danbooru's. */
    const isMods = (node: FixtureNode): boolean => {
      const name = node.a?.['class'];
      return typeof name === 'string' && name.startsWith('ex-utb-');
    };
    /** A tree without Upload To Danbooru's buttons. */
    const withoutMods = (node: FixtureNode): FixtureNode => ({
      ...node,
      ...(node.c === undefined
        ? {}
        : {c: node.c.filter(child => !isMods(child)).map(withoutMods)}),
    });
    /** Upload To Danbooru's button, as it put it in each link. */
    const modsButton = (node: FixtureNode): FixtureNode | undefined =>
      isMods(node)
        ? node
        : (node.c ?? []).map(modsButton).find(found => found !== undefined);

    /** The expanded artwork page with the phone's pages in place. */
    function phonePage(id: number, pages: FixtureNode): string {
      const {body} = artworkPage(VIEWS.expanded, id);
      const captured = renderNode(
        withArtworkId(
          excerpt('touch-artwork-pages', 'the pages'),
          SHOWN,
          String(id),
        ),
      );
      expect(body).toContain(captured);
      return body.replace(
        captured,
        renderNode(withArtworkId(pages, SHOWN, String(id))),
      );
    }

    /** Each page's own button and strip, and what the button uploads. */
    async function perPage(
      page: Page,
    ): Promise<{buttons: number; strips: number; picture: string | null}[]> {
      return page.$$eval('.manga-page', cells =>
        cells.map(cell => ({
          buttons: cell.querySelectorAll(':scope > .pdsu-upload').length,
          strips: cell.querySelectorAll(':scope > .pdsu-strip').length,
          picture:
            cell
              .querySelector('img[data-big]')
              ?.getAttribute('src')
              ?.replace(/^.*\//, '') ?? null,
        })),
      );
    }

    /**
     * Puts Upload To Danbooru's button first in each link of a page, as the
     * Mod does, through the DOM: an HTML parser would not nest one link in
     * another.
     */
    async function addModsButtons(page: Page): Promise<void> {
      const button = modsButton(PHONE_PAGES);
      expect(button).toBeDefined();
      await page.evaluate(
        html => {
          document.querySelectorAll('.manga-page > a').forEach(link => {
            const made = document.createElement('template');
            made.innerHTML = html;
            link.prepend(made.content);
          });
        },
        renderNode(button ?? {}),
      );
    }

    it('keep the buttons of the pages after "See all" that it puts its own in', async () => {
      const id = 626;
      const site = {posts: postsOf(id, [0])};
      const session = await openPixiv(browser, {
        body: phonePage(id, withoutMods(PHONE_PAGES)),
        path: `/artworks/${String(id)}`,
        store: freshAccount(),
        responder: request => ({
          kind: 'reply',
          ...answerDanbooru(request.url, site),
        }),
      });
      await addModsButtons(session.page);
      expect(
        await session.page
          .locator('.manga-page > a > a.ex-utb-upload-button')
          .count(),
      ).toBe(2);
      await runUserscript(session);
      await session.page.waitForTimeout(800);
      expect(await perPage(session.page)).toEqual([
        {buttons: 1, strips: 1, picture: `${String(id)}_p0_master1200.jpg`},
        {buttons: 1, strips: 1, picture: `${String(id)}_p1_master1200.jpg`},
      ]);
      // Each uploads its own page: its original, not the Mod's icon.
      const pictures = await session.page.$$eval(
        '.manga-page img[data-big]',
        images => images.map(img => img.getAttribute('data-big') ?? ''),
      );
      const found = await buttons(session.page);
      expect(found.map(b => b.href)).toEqual(
        pictures.map(picture => onePicture(String(id), picture)),
      );
      expect(found.map(b => b.posted)).toEqual([true, false]);
      // The summary counts the pages, not the Mod's images.
      expect(
        await session.page.$$eval('.pdsu-summary > .pdsu-bar-seg', segments =>
          segments.map(segment => segment.getAttribute('data-state')),
        ),
      ).toEqual(['found', 'missing']);
      expect(session.errors).toEqual([]);
      await session.close();
    });

    it('keep them when it comes after this script, as it did on the phone', async () => {
      const id = 627;
      const session = await run(
        browser,
        phonePage(id, withoutMods(PHONE_PAGES)),
        {path: `/artworks/${String(id)}`, posts: postsOf(id, [0])},
      );
      const drawn = await perPage(session.page);
      expect(drawn.map(cell => cell.buttons)).toEqual([1, 1]);
      // About half a second after this script drew, the Mod put its button
      // first in each link (recording #24).
      await addModsButtons(session.page);
      await session.page.waitForTimeout(800);
      expect(await perPage(session.page)).toEqual(drawn);
      expect(session.errors).toEqual([]);
      await session.close();
    });
  });

  it('upload a ugoira as a whole work', async () => {
    const {body, path} = artworkPage(VIEWS.ugoira, 622);
    const session = await run(browser, body, {path});
    expect((await buttons(session.page)).map(b => b.href)).toEqual([
      wholeWork('622'),
    ]);
    await session.close();
  });

  it('upload each page after "See all" by its original, the ones not shown yet as well', async () => {
    const {body, path} = artworkPage(VIEWS.expanded, 623);
    const session = await run(browser, body, {
      path,
      posts: postsOf(623, [0, 2]),
    });
    const found = await buttons(session.page);
    expect(found.map(b => b.picture?.match(/_p(\d)_/)?.[1])).toEqual([
      '0',
      '1',
      '2',
      '3',
    ]);
    // The original pixiv gives each page: Danbooru need not look for it.
    expect(
      found.map(b => b.original?.match(/\/img-original\/.*_p(\d)\.png$/)?.[1]),
    ).toEqual(['0', '1', '2', '3']);
    expect(found.map(b => b.href)).toEqual(
      found.map(b => onePicture('623', b.original ?? '')),
    );
    expect(found.map(b => b.posted)).toEqual([true, false, true, false]);
    await session.close();
  });
});

describe('the round button of the zoom viewer', () => {
  /** What the round button shows; null without one. */
  async function fixed(
    page: Page,
  ): Promise<{state: string; action: string; href: string | null} | null> {
    return page.evaluate(() => {
      const button = document.querySelector('.pdsu-fixed');
      return button === null
        ? null
        : {
            state: button.getAttribute('data-state') ?? '',
            action: button.getAttribute('data-action') ?? '',
            href: button.getAttribute('href'),
          };
    });
  }

  /** The original of a page, as the zoom viewer shows it. */
  function original(id: number, page: number): string {
    return `https://i.pximg.net/img-original/img/${shownDate(VIEWS.single)}/${String(id)}_p${String(page)}.png`;
  }

  it('is not on the artwork page: it comes with the viewer and goes with it', async () => {
    const view = artworkPage(VIEWS.single, 630);
    const session = await run(browser, view.body, {
      path: view.path,
      posts: postsOf(630, [0]),
    });
    expect(await fixed(session.page)).toBeNull();
    await openZoom(session.page, 630);
    expect(await fixed(session.page)).toEqual({
      state: 'found',
      action: 'open',
      href: `${DANBOORU}posts/6300`,
    });
    await closeZoom(session.page, view.body);
    expect(await fixed(session.page)).toBeNull();
    // The artwork page is as it was: its summary, and no second lookup.
    expect(
      await session.page.locator('.pdsu-summary').getAttribute('data-state'),
    ).toBe('found');
    expect(session.requests).toHaveLength(1);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('sits in the bottom-left corner, above the zoom controls, 44px', async () => {
    const {body, path} = zoomViewer(631);
    const session = await run(browser, body, {path});
    const box = await session.page.locator('.pdsu-fixed').boundingBox();
    const controls = await session.page.locator('.zoom-controls').boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.x).toBeLessThan(24);
    const bottom = (box?.y ?? 0) + (box?.height ?? 0);
    expect(bottom).toBeLessThanOrEqual((controls?.y ?? 0) - 8);
    expect(bottom).toBeGreaterThan((controls?.y ?? 0) - 24);
    await session.close();
  });

  it('stays above the zoom controls when they come to take more room', async () => {
    const {body, path} = zoomViewer(629);
    const session = await run(browser, body, {path});
    await session.page.evaluate(() => {
      const controls = document.querySelector('.zoom-controls');
      if (controls instanceof HTMLElement) {
        controls.style.height = '140px';
      }
    });
    // By the next poll at the latest.
    await session.page.waitForTimeout(2500);
    const box = await session.page.locator('.pdsu-fixed').boundingBox();
    const controls = await session.page.locator('.zoom-controls').boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
      (controls?.y ?? 0) - 8,
    );
    await session.close();
  });

  it('shows wherever the viewer lies in the page', async () => {
    // The viewer covers the screen, whatever place its element has in the
    // page under it: here six screens down.
    const {body, path} = zoomViewer(639);
    const session = await run(
      browser,
      `<div style="height:4050px"></div>${body}`,
      {path, posts: postsOf(639, [0])},
    );
    expect((await fixed(session.page))?.state).toBe('found');
    await session.close();
  });

  it('opens the post of the picture viewed', async () => {
    const {body, path} = zoomViewer(632);
    const session = await run(browser, body, {path, posts: postsOf(632, [0])});
    expect(await fixed(session.page)).toEqual({
      state: 'found',
      action: 'open',
      href: `${DANBOORU}posts/6320`,
    });
    await session.page.locator('.pdsu-fixed').tap();
    expect(await opened(session.page)).toEqual([`${DANBOORU}posts/6320`]);
    await session.close();
  });

  it("acts on the user's tap only, and opens its own address whatever the page writes on it", async () => {
    const {body, path} = zoomViewer(632);
    const session = await run(browser, body, {path, posts: postsOf(632, [0])});
    expect((await fixed(session.page))?.action).toBe('open');
    await session.page.evaluate(() => {
      const button = document.querySelector<HTMLAnchorElement>('.pdsu-fixed');
      if (button !== null) {
        button.href = 'https://elsewhere.example/c';
        button.dataset['action'] = 'upload';
        button.dataset['artwork'] = '1';
        button.click();
      }
    });
    expect(await opened(session.page)).toEqual([]);
    expect(session.page.context().pages()).toHaveLength(1);
    await session.page.locator('.pdsu-fixed').tap();
    expect(await opened(session.page)).toEqual([`${DANBOORU}posts/6320`]);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('uploads the picture viewed, by the address of its original', async () => {
    const {body, path} = zoomViewer(633);
    const session = await run(browser, body, {path});
    const upload = onePicture('633', original(633, 0));
    expect(await fixed(session.page)).toEqual({
      state: 'missing',
      action: 'upload',
      href: upload,
    });
    await session.page.locator('.pdsu-fixed').tap();
    expect(await opened(session.page)).toEqual([upload]);
    await session.close();
  });

  it.each([
    {name: 'missing while other pages are posted', pages: [0, 1], post: null},
    {name: 'found by its own post', pages: [0, 2], post: 6342},
  ])(
    'judges the page viewed of a work of several pages: $name',
    async ({pages, post}) => {
      const view = artworkPage(VIEWS.multi, 634);
      const session = await run(browser, view.body, {
        path: view.path,
        posts: postsOf(634, pages),
      });
      // The third page, as after "See all" and a tap on it.
      await openZoom(session.page, 634, 2);
      expect(await fixed(session.page)).toEqual(
        post === null
          ? {
              state: 'missing',
              action: 'upload',
              href: onePicture('634', original(634, 2)),
            }
          : {
              state: 'found',
              action: 'open',
              href: `${DANBOORU}posts/${String(post)}`,
            },
      );
      await session.close();
    },
  );

  it('stands for the whole work when the work has one page', async () => {
    // A post whose source is the artwork page names no page.
    const view = artworkPage(VIEWS.single, 635);
    const session = await run(browser, view.body, {
      path: view.path,
      posts: [
        pixivPost(6350, 635, 0, {
          source: 'https://www.pixiv.net/artworks/635',
        }),
      ],
    });
    await openZoom(session.page, 635);
    expect(await fixed(session.page)).toEqual({
      state: 'found',
      action: 'open',
      href: `${DANBOORU}posts/6350`,
    });
    await session.close();
  });

  it('tries a failed lookup again', async () => {
    const posts: StubPost[] = postsOf(636, [0]);
    let failures = 2;
    const {body, path} = zoomViewer(636);
    const session = await run(browser, body, {
      path,
      responder: (request): StubReply => {
        if (failures > 0) {
          failures -= 1;
          return {kind: 'error'};
        }
        return {kind: 'reply', ...answerDanbooru(request.url, {posts})};
      },
    });
    await session.page.waitForTimeout(2000);
    expect(await fixed(session.page)).toEqual({
      state: 'failed',
      action: 'retry',
      href: null,
    });
    await session.page.locator('.pdsu-fixed').tap();
    await session.page.waitForTimeout(500);
    expect((await fixed(session.page))?.state).toBe('found');
    expect(session.requests).toHaveLength(3);
    expect(await opened(session.page)).toEqual([]);
    await session.close();
  });

  it('does nothing while the lookup runs', async () => {
    const {body, path} = zoomViewer(637);
    const session = await run(browser, body, {
      path,
      responder: async () => new Promise<StubReply>(() => undefined),
    });
    expect(await fixed(session.page)).toEqual({
      state: 'checking',
      action: 'wait',
      href: null,
    });
    // It pulses while it waits.
    expect(
      await session.page
        .locator('.pdsu-fixed')
        .evaluate(button => getComputedStyle(button).animationName),
    ).toBe('pdsu-pulse');
    await session.page.locator('.pdsu-fixed').tap();
    expect(await opened(session.page)).toEqual([]);
    await session.close();
  });

  it('follows the viewer to another picture', async () => {
    const view = artworkPage(VIEWS.multi, 638);
    const session = await run(browser, view.body, {
      path: view.path,
      posts: postsOf(638, [1]),
    });
    await openZoom(session.page, 638, 0);
    expect((await fixed(session.page))?.state).toBe('missing');
    // The viewer moves on to the second page: its picture and the address.
    await session.page.evaluate(() => {
      const img = document.querySelector('img.scaled-image');
      img?.setAttribute(
        'src',
        img.getAttribute('src')?.replace('_p0', '_p1') ?? '',
      );
      history.replaceState(null, '', '#big_1');
    });
    await session.page.waitForTimeout(800);
    expect(await fixed(session.page)).toEqual({
      state: 'found',
      action: 'open',
      href: `${DANBOORU}posts/6381`,
    });
    expect(await session.page.locator('.pdsu-fixed').count()).toBe(1);
    expect(session.requests).toHaveLength(1);
    await session.close();
  });
});

describe('the pages of the vertical viewer', () => {
  /** The sample of a page, as the viewer shows it first. */
  function sample(id: number, page: number): string {
    return `https://i.pximg.net/img-master/img/${shownDate(VIEWS.single)}/${String(id)}_p${String(page)}_master1200.jpg`;
  }

  /** What each page's box holds of the script's, in page order. */
  async function pages(page: Page): Promise<
    {
      buttons: number;
      bars: number;
      href: string | null;
      posted: boolean;
      corner: boolean;
    }[]
  > {
    return page.$$eval('#manga-viewer .page-container', boxes =>
      boxes.map(box => {
        const button = box.querySelector(':scope > .pdsu-upload');
        button?.dispatchEvent(new PointerEvent('pointerdown'));
        const at = button?.getBoundingClientRect();
        const within = box.getBoundingClientRect();
        return {
          buttons: box.querySelectorAll('.pdsu-upload').length,
          bars: box.querySelectorAll('.pdsu-bar').length,
          href: button?.getAttribute('href') ?? null,
          posted: button?.hasAttribute('data-posted') ?? false,
          corner:
            at !== undefined &&
            Math.abs(at.left - within.left) <= 6 &&
            Math.abs(at.top - within.top) <= 6,
        };
      }),
    );
  }

  it('each get an upload button for that page, in their corner, and no bar', async () => {
    const {body, path} = pagesViewer(640);
    const session = await run(browser, body, {path, posts: postsOf(640, [1])});
    expect(await pages(session.page)).toEqual(
      [0, 1, 2].map(page => ({
        buttons: 1,
        bars: 0,
        href: onePicture('640', sample(640, page)),
        posted: page === 1,
        corner: true,
      })),
    );
    // The round button is the zoom viewer's.
    expect(await session.page.locator('.pdsu-fixed').count()).toBe(0);
    // One request, for the work and for the artist's others at the end of
    // the viewer.
    expect(askedIds(session)).toContain('640');
    expect(session.requests).toHaveLength(1);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  /** The state each page's button shows, its words, and how its ring is drawn. */
  async function rings(
    page: Page,
  ): Promise<{state: string | null; label: string | null; ring: string}[]> {
    return page.$$eval('#manga-viewer .page-container > .pdsu-upload', found =>
      found.map(button => {
        const icon = button.querySelector('svg');
        const style = icon === null ? null : getComputedStyle(icon);
        return {
          state: button.getAttribute('data-state'),
          label: button.getAttribute('aria-label'),
          ring:
            style === null
              ? ''
              : `${style.borderTopStyle} ${style.borderTopWidth} ${style.borderTopColor}`,
        };
      }),
    );
  }

  it('show the state of their page on the ring of their button', async () => {
    // The first page posted, the second in an older version only, the
    // third not at all.
    const {body, path} = pagesViewer(643);
    const session = await run(browser, body, {
      path,
      posts: [
        ...postsOf(643, [0]),
        pixivPost(6431, 643, 1, {
          source: pixivSource(643, 1, '2010/01/02/03/04/05'),
        }),
      ],
    });
    const shown = await rings(session.page);
    expect(shown.map(ring => ring.state)).toEqual([
      'found',
      'revised',
      'missing',
    ]);
    expect(shown.map(ring => ring.label)).toEqual([
      'Upload to Danbooru: Page 1 is on Danbooru',
      'Upload to Danbooru: On Danbooru, but an older version (2010-01-02)',
      'Upload to Danbooru: Page 3 is not on Danbooru (other pages are)',
    ]);
    // By shape as well as colour, as on the round button: solid, double,
    // solid in another colour.
    expect(shown.map(ring => ring.ring.split(' ')[0])).toEqual([
      'solid',
      'double',
      'solid',
    ]);
    expect(new Set(shown.map(ring => ring.ring)).size).toBe(3);
    // The ring is drawn inside the button, which stays 26px across, and
    // around an icon as large as without one: 14 of its 24 units on 18px.
    const sizes = await session.page.$$eval(
      '#manga-viewer .page-container > .pdsu-upload > svg',
      icons =>
        icons.map(icon => ({
          button: icon.getBoundingClientRect().width,
          icon:
            Math.round(
              (icon.querySelector('path')?.getBoundingClientRect().width ?? 0) *
                10,
            ) / 10,
        })),
    );
    expect(sizes).toEqual(
      Array.from({length: 3}, () => ({button: 26, icon: 10.5})),
    );
    await session.close();
  });

  it.each([
    {
      name: 'a lookup under way',
      state: 'checking',
      shape: 'solid 1px',
      responder: async (): Promise<StubReply> =>
        new Promise<StubReply>(() => undefined),
    },
    {
      name: 'a lookup that failed',
      state: 'failed',
      shape: 'dotted 2px',
      responder: (): StubReply => ({kind: 'reply', status: 404, body: ''}),
    },
  ])('show $name on the ring as well', async ({state, shape, responder}) => {
    const {body, path} = pagesViewer(644);
    const session = await run(browser, body, {path, responder});
    const shown = await rings(session.page);
    expect(shown.map(ring => ring.state)).toEqual([state, state, state]);
    expect(shown[0]?.ring.startsWith(shape)).toBe(true);
    await session.close();
  });

  it('upload the original once the viewer has loaded it', async () => {
    const {body, path} = pagesViewer(641);
    const session = await run(browser, body, {path});
    const original =
      'https://i.pximg.net/img-original/img/2000/01/01/00/00/02/641_p1.png';
    await session.page.evaluate(address => {
      document
        .querySelectorAll('#manga-viewer img.original-page')[1]
        ?.setAttribute('src', address);
    }, original);
    await session.page.waitForTimeout(800);
    expect((await pages(session.page)).map(shown => shown.href)).toEqual([
      onePicture('641', sample(641, 0)),
      onePicture('641', original),
      onePicture('641', sample(641, 2)),
    ]);
    // The same buttons, written to again: none was added.
    expect(
      await session.page.locator('.page-container .pdsu-upload').count(),
    ).toBe(3);
    await session.close();
  });

  it('upload the page with a tap, and nothing else happens', async () => {
    const {body, path} = pagesViewer(642);
    const session = await run(browser, body, {path});
    await session.page.locator('.page-container .pdsu-upload').nth(2).tap();
    expect(await opened(session.page)).toEqual([
      onePicture('642', sample(642, 2)),
    ]);
    await session.close();
  });
});

describe('keeping the buttons right', () => {
  it('changes nothing on an artwork page while nothing changes', async () => {
    const {body, path} = artworkPage(VIEWS.expanded, 660);
    const session = await run(browser, body, {path, posts: postsOf(660, [1])});
    const before = await session.page.evaluate(() => window.pdsuTest.mutations);
    await session.page.waitForTimeout(4500);
    expect(await session.page.evaluate(() => window.pdsuTest.mutations)).toBe(
      before,
    );
    await session.close();
  });

  it('drops the address of the last picture when the next one fails', async () => {
    const posts = postsOf(661, [0]);
    const {body, path} = zoomViewer(661);
    const session = await run(browser, body, {
      path,
      responder: (request): StubReply =>
        request.url.includes('662')
          ? {kind: 'reply', status: 404, body: ''}
          : {kind: 'reply', ...answerDanbooru(request.url, {posts})},
    });
    const button = session.page.locator('.pdsu-fixed');
    expect(await button.getAttribute('href')).toBe(`${DANBOORU}posts/6610`);
    // The touch app moves on to another artwork with the viewer open.
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/662#big_0');
      const img = document.querySelector('img.scaled-image');
      img?.setAttribute(
        'src',
        img.getAttribute('src')?.replace('/661_p0', '/662_p0') ?? '',
      );
    });
    await session.page.waitForTimeout(800);
    expect(await button.getAttribute('data-action')).toBe('retry');
    expect(await button.getAttribute('href')).toBeNull();
    await session.close();
  });

  it('keeps the button on a thumbnail of the artwork the page moves to', async () => {
    const {html} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      670,
      2,
    );
    const session = await run(browser, touchList(html));
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/670');
    });
    await session.page.waitForTimeout(2500);
    expect(await session.page.locator('.pdsu-upload').count()).toBe(2);
    await session.close();
  });
});

describe('next to Upload To Danbooru', () => {
  /** Adds Upload To Danbooru's button before each list link. */
  async function addTheirButtons(page: Page): Promise<void> {
    await page.evaluate(() => {
      for (const link of document.querySelectorAll(
        '.works-item a.thumbnail-link',
      )) {
        const button = document.createElement('a');
        button.className =
          'ex-utb-upload-button ex-utb-upload-button-absolute ex-utb-upload-button-bottom-left';
        button.href = 'https://danbooru.donmai.us/uploads/new';
        link.before(button);
      }
    });
  }

  /** Whether each of their buttons is shown. */
  async function theirsShown(page: Page): Promise<boolean[]> {
    return page.$$eval('.ex-utb-upload-button', found =>
      found.map(button => getComputedStyle(button).display !== 'none'),
    );
  }

  it('hides its buttons on a phone, where this script has its own', async () => {
    const {html} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      640,
      2,
    );
    const session = await run(browser, touchList(html));
    await addTheirButtons(session.page);
    expect(await theirsShown(session.page)).toEqual([false, false]);
    await session.close();
  });

  it('leaves them alone on a desktop with the desktop pages switched off, where this script does nothing', async () => {
    const {html} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      650,
      2,
    );
    const session = await run(browser, touchList(html), {
      profile: FIREFOX_DESKTOP,
      store: {...freshAccount(), desktopPages: false},
    });
    await addTheirButtons(session.page);
    expect(await theirsShown(session.page)).toEqual([true, true]);
    await session.close();
  });
});
