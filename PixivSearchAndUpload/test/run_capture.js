// Scenarios for capture.user.js: what a snapshot keeps and replaces, the
// recording (across a page load, the back-forward cache and other tabs), and
// saving. Playwright Chromium, phone pages with touch, stub GM_* functions
// whose store is shared by the tabs of a context, as in a userscript
// manager, and a synthetic pixiv-like page.
//
//   node run_capture.js            every scenario
//   node run_capture.js c1 c3      the scenarios whose names start so
//
// PDSU_CAPTURE=<file> runs the scenarios against another copy of the script.
const {chromium} = require('playwright');
const fs = require('fs');
const path = require('path');

const SCRIPT = fs.readFileSync(
    process.env.PDSU_CAPTURE || path.join(__dirname, 'capture.user.js'),
    'utf8');
const PHONE = {
  viewport: {width: 360, height: 800}, hasTouch: true, isMobile: true,
};
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAC' +
    'hwGA60e6kgAAAABJRU5ErkJggg==',
    'base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A long SVG path, which a capture cuts short.
const HEART = 'M16 4C9.4 4 4 9.4 4 16s5.4 12 12 12 12-5.4 12-12S22.6 4 16 ' +
    '4zm0 22c-5.5 0-10-4.5-10-10S10.5 6 16 6s10 4.5 10 10-4.5 10-10 10z';

// Values the synthetic page holds that must not reach a capture.
const SECRETS = [
  '123456789', '55555555', '111111111', '222222222', '333333333', '444444444',
  '1234567', '0123456789abcdef0123456789abcdef', '4f3b2a10', '9a8b7c6d',
  '2024/05/06', '2024-05-06', '2024-05-07', '2020/01/02', '07:08',
  '初音ミク', '%E5%88%9D', '秘密', 'ArtistSecret', 'Akaringo', 'akaringo',
  'my secret search', 'token123', '999999', 'secretname', 'secretquery',
  'creatorsub', 'touhou', 'VOCALOID', 'vocaloid',
];

// GM_* stubs. window.__store is set by the page's first script from the
// Node side; every write goes back to Node, which copies it to the other
// tabs, so a store survives a page load and is shared as in a manager.
const STUBS = `
  window.GM_getValue = (k, d) => (k in window.__store ? window.__store[k] : d);
  window.GM_setValue = (k, v) => {
    window.__store[k] = v;
    window.__persist(k, JSON.stringify(v));
  };
  window.GM_deleteValue = (k) => {
    delete window.__store[k];
    window.__persist(k, null);
  };
  window.GM_listValues = () => Object.keys(window.__store);
  window.__menu = {};
  window.GM_registerMenuCommand = (label, fn) => {
    window.__menu[label.split(' ')[0]] = fn;
    return label;
  };
  window.__downloads = [];
  window.GM_download = (d) => window.__downloads.push(d);
  window.GM_info = {scriptHandler: 'Tampermonkey', version: '5.3.3'};
  window.__toasts = [];
  new MutationObserver(() => {
    const t = document.querySelector('.pdsu-cap-toast');
    if (t && window.__toasts[window.__toasts.length - 1] !== t.textContent) {
      window.__toasts.push(t.textContent);
    }
  }).observe(document, {childList: true, subtree: true});
`;

/**
 * A page shaped like the pixiv markup the main script is expected to meet,
 * with something to hide in every place a capture looks.
 * @param {!Object} store
 * @return {string}
 */
function pageHtml(store) {
  const thumb = (id, file) => `
    <div data-ga4-label="thumbnail" style="position:relative;width:170px">
      <a data-ga4-label="thumbnail_link" data-gtm-value="${id}"
         href="/artworks/${id}">
        <img alt="秘密のタイトル - ArtistSecret" src="${file}"
             style="width:170px;height:170px">
        <div class="badge">R-18</div><div class="count"><span>3</span></div>
      </a>
      <div class="title">秘密のタイトル</div>
    </div>`;
  const big = 'https://i.pximg.net/c/250x250_80_a2/img-master/img/' +
      '2024/05/06/07/08/09/111111111_p0_square1200.jpg';
  const hashed = 'https://i.pximg.net/c/360x360_70/custom-thumb/img/' +
      '2024/05/06/07/08/09/222222222-0123456789abcdef0123456789abcdef_p0_' +
      'custom1200.jpg';
  const booth = 'https://booth.pximg.net/' +
      '4f3b2a10-1111-2222-3333-444455556666/i/1234567/' +
      '9a8b7c6d-1111-2222-3333-444455556666_base_resized.jpg';
  return `<!doctype html><html lang="ja" data-theme="default"><head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta property="og:title" content="秘密のタイトル">
    <meta name="twitter:app:url:googleplay" content="pixiv://illusts/123456789">
    <meta name="global-data" content='{"userData":{"id":"55555555",` +
    `"pixivId":"akaringo_secret","name":"AkaringoTestName"},"premium":false}'>
    <link rel="stylesheet"
          href="https://s.pximg.net/touch/build/app.abc123.css">
    <script>window.__store = ${JSON.stringify(store)};</script>
    <script>window.secret = "token123";</script>
    <title>秘密のタイトル - pixiv</title>
    </head><body style="margin:0">
    <div id="root" data-ga4-label="page_root">
      <header style="position:fixed;top:0;left:0;right:0;height:48px;
          background:#fff;z-index:5">
        <a href="/users/55555555" aria-label="AkaringoTestName">
          <img src="https://i.pximg.net/user-profile/img/2020/01/02/03/04/05/` +
    `55555555_0123456789abcdef0123456789abcdef_170.jpg"></a>
        <span>AkaringoTestName</span>
        <a href="/stacc/secretname">stacc</a>
        <form action="/search"><input name="q" value="my secret search"></form>
      </header>
      <main style="padding-top:48px">
        <a href="/tags/%E5%88%9D%E9%9F%B3%E3%83%9F%E3%82%AF/artworks">#初音ミク</a>
        <a href="/search?q=secretquery&s_mode=s_tag">search</a>
        <a href="/search?scd=2024-05-06&ecd=2024-05-07&` +
    `pixiv_id=akaringo_secret">dates</a>
        <a href="/users/55555555/bookmarks/artworks/touhou">bookmark tag</a>
        <a href="/users/55555555/illustrations/VOCALOID">work tag</a>
        <a href="https://creatorsub.fanbox.cc/posts/999999">fanbox</a>
        <a href="https://akaringo-art.com/">site</a>
        <a href="https://www.akaringo.jp/gallery">site</a>
        <a href="https://akaringo.co.jp/">site</a>
        <a href="#comment-55555555">comment</a>
        <img src="${booth}" style="width:10px;height:10px">
        <time datetime="2024-05-06T07:08:09">2024/05/06</time>
        <span>ユーザーID: </span><span>55555555</span>
        <span>2024</span>年<span>5/6 07:08</span><span>😍😍</span>
        <div data-user-name="akaringo_secret" data-gtm-label="touhou_project"
             data-click-action="follow_akaringo_secret"
             data-ga4-entity-id="illust/123456789"
             data-x='{"touhou":3,"akaringo_secret":1}'></div>
        <div data-gtm-value="vocaloid"></div><div data-gtm-value="vocaloid">
        </div><div data-gtm-value="vocaloid"></div>
        <label for="bookmark-tag-touhou">tag</label>
        <section id="list">
          ${thumb('111111111', big)}${thumb('111111111', big)}
          ${thumb('222222222', hashed)}
        </section>
        <div style="background-image:url('${big}');width:10px;height:10px">
        </div>
        <button type="button"><svg viewBox="0 0 32 32"><path d="${HEART}"/>
          </svg><span>いいね！</span></button>
        <iframe src="https://pagead2.googlesyndication.com/x?client=ca-pub-999999"></iframe>
        <div style="height:2400px"></div>
      </main>
    </div></body></html>`;
}

/**
 * A phone browser whose tabs share one GM_* store (`store`, kept in step on
 * the Node side).
 * @param {!Object} browser
 * @param {!Object} store
 * @return {!Promise<!Object>} The context, the errors its pages report, and
 *     functions to open a tab, run the script in a page and watch a page.
 */
async function phone(browser, store) {
  const ctx = await browser.newContext(
      Object.assign({acceptDownloads: true}, PHONE));
  const errors = [];
  await ctx.exposeBinding('__persist', ({page}, k, v) => {
    if (v === null) {
      delete store[k];
    } else {
      store[k] = JSON.parse(v);
    }
    for (const other of ctx.pages()) {
      if (other !== page) {
        other.evaluate(([k, v]) => {
          if (v === null) {
            delete window.__store[k];
          } else {
            window.__store[k] = JSON.parse(v);
          }
        }, [k, v]).catch(() => {});
      }
    }
  });
  await ctx.addInitScript(STUBS);
  await ctx.route('**/*', (route) => {
    const req = route.request();
    if (req.resourceType() === 'document' &&
        req.url().startsWith('https://www.pixiv.net/')) {
      return route.fulfill({status: 200, contentType: 'text/html',
        body: pageHtml(store)});
    }
    if (req.resourceType() === 'image') {
      return route.fulfill({status: 200, contentType: 'image/png', body: PNG});
    }
    return route.fulfill({status: 200, contentType: 'text/plain', body: ''});
  });
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push('console: ' + m.text());
      }
    });
  };
  // Runs the script in a page, as a manager does on every page load.
  const load = (page) => page.addScriptTag({content: SCRIPT});
  const tab = async (urlPath = '/artworks/123456789') => {
    const page = await ctx.newPage();
    watch(page);
    await page.goto('https://www.pixiv.net' + urlPath);
    await load(page);
    return page;
  };
  return {ctx, errors, tab, load, watch};
}

/**
 * @param {!Object} store
 * @return {!Array<string>} The stored capture strings.
 */
function captures(store) {
  return Object.keys(store).filter((k) => k.startsWith('cap:'))
      .map((k) => store[k]);
}

/**
 * @param {?Object} tree
 * @yield {!Object} Every element of a capture tree.
 */
function* nodes(tree) {
  if (!tree || typeof tree !== 'object') {
    return;
  }
  yield tree;
  for (const c of tree.c || []) {
    yield* nodes(c);
  }
}

/**
 * @param {string} text
 * @return {!Array<string>} The secrets found in text.
 */
function leaks(text) {
  return SECRETS.filter((s) => text.includes(s));
}

/**
 * @param {!Object} store
 * @return {!Array<string>} Recording keys still in the store.
 */
function leftovers(store) {
  return Object.keys(store).filter((k) => k.startsWith('rec:'));
}

/**
 * @param {!Object} page
 * @return {!Promise<boolean>} Whether the recording indicator is shown.
 */
function chip(page) {
  return page.evaluate(() => !!document.querySelector('.pdsu-cap-chip'));
}

// Dispatched in a page as if it had come back from the back-forward cache.
const RESTORE = `window.dispatchEvent(
    new PageTransitionEvent('pageshow', {persisted: true}))`;

const scenarios = {
  // A snapshot keeps structure and interface words, replaces every secret,
  // and keeps an artwork's link and image on the same stand-in ID.
  async c1_snapshot(browser) {
    const store = {};
    const {ctx, errors, tab} = await phone(browser, store);
    const page = await tab();
    await page.evaluate(() => window.__menu.Snapshot());
    await sleep(200);
    const caps = captures(store);
    const text = caps[0] || '';
    const snap = JSON.parse(text || 'null');
    const all = snap ? [...nodes(snap.tree)] : [];
    const href = (re) =>
      (all.find((n) => n.t === 'a' && n.a && re.test(n.a.href)) ||
          {a: {}}).a.href;
    const links = all.filter((n) => n.t === 'a' && n.a &&
        /^\/artworks\/\d+$/.test(n.a.href));
    const imgs = all.filter((n) => n.t === 'img');
    const firstId = links[0] && links[0].a.href.split('/').pop();
    const firstImg = links[0] && links[0].c.find((c) => c.t === 'img');
    const hashedImg = imgs.find((n) => /custom-thumb/.test(n.a.src));
    const header = all.find((n) => n.t === 'header');
    const dateOf = (n) => n && n.a.src.split('/img/')[1].slice(0, 19);
    const out = {
      captures: caps.length,
      leaks: leaks(text),
      noHashes: !/"h":"/.test(text) && /"t":"x\d+"/.test(text),
      kept: {
        badge: text.includes('"R-18"'),
        count: text.includes('{"#":"3"}'),
        like: text.includes('いいね！'),
        viewport: text.includes('width=device-width, initial-scale=1'),
        label: text.includes('"data-ga4-label":"thumbnail_link"'),
        root: text.includes('"data-ga4-label":"page_root"'),
        entity: /"data-ga4-entity-id":"illust\/1\d{8}"/.test(text),
        idText: /\{"#":"1\d{8}"\}/.test(text),
      },
      emojiHidden: !text.includes('😍'),
      linkCount: links.length,
      sameIdOnImage: !!firstImg &&
          firstImg.a.src.includes('/' + firstId + '_p0_square1200.jpg'),
      pageIsArtwork: !!snap && /\/artworks\/\d{9}$/.test(snap.page),
      hashedFile: hashedImg && hashedImg.a.src.split('/').pop(),
      date: dateOf(firstImg),
      hashedDate: dateOf(hashedImg),
      profileDate: dateOf(imgs.find((n) => /user-profile/.test(n.a.src))),
      tagLink: href(/\/tags\//),
      searchLink: href(/s_mode/),
      bookmarkTag: href(/\/bookmarks\//),
      workTag: href(/\/illustrations\//),
      fanbox: href(/fanbox/),
      ownSite: href(/\.com\/$/),
      title: snap && snap.env.title,
      headerFixed: !!header && header.s.p === 'fixed' && header.r[3] === 48,
      env: snap && {ua: !!snap.env.ua, inner: snap.env.inner,
        coarse: snap.env.media.pointerCoarse, manager: snap.env.manager},
      elements: snap && snap.stats.elements,
      errors,
    };
    out.pass = out.captures === 1 && out.leaks.length === 0 && out.noHashes &&
        Object.values(out.kept).every(Boolean) && out.emojiHidden &&
        out.linkCount === 3 &&
        out.sameIdOnImage && out.pageIsArtwork &&
        /^1\d{8}-0{31}1_p0_custom1200\.jpg$/.test(out.hashedFile) &&
        /^2000\/01\/01\/00\/00\/0\d$/.test(out.date) &&
        out.date === out.hashedDate && out.date !== out.profileDate &&
        /^\/tags\/s\d+\/artworks$/.test(out.tagLink) &&
        /^\/search\?q=s\d+&s_mode=s_tag$/.test(out.searchLink) &&
        /^\/users\/1\d{8}\/bookmarks\/artworks\/w\d+$/.test(out.bookmarkTag) &&
        /^\/users\/1\d{8}\/illustrations\/w\d+$/.test(out.workTag) &&
        /^https:\/\/h\d+\.fanbox\.cc\/s\d+$/.test(out.fanbox) &&
        /^https:\/\/h\d+\.com\/$/.test(out.ownSite) &&
        typeof out.title === 'object' && out.headerFixed &&
        out.env.coarse === true && errors.length === 0;
    await ctx.close();
    return out;
  },

  // A recording logs what the main script must know: added and removed
  // thumbnails, a reused image, text that changes, navigation, scrolling
  // and taps.
  async c2_recording(browser) {
    const store = {};
    const {ctx, errors, tab} = await phone(browser, store);
    const page = await tab('/discovery');
    await page.evaluate(() => window.__menu.Record());
    await sleep(300);
    const shown = await chip(page);
    await page.evaluate(() => {
      const list = document.getElementById('list');
      const cell = list.firstElementChild.cloneNode(true);
      cell.querySelector('a').href = '/artworks/333333333';
      cell.querySelector('img').src = 'https://i.pximg.net/c/250x250_80_a2/' +
          'img-master/img/2024/05/06/07/08/09/333333333_p0_square1200.jpg';
      list.appendChild(cell);
      // pixiv reuses an image for another artwork.
      list.children[1].querySelector('img').src =
          'https://i.pximg.net/c/250x250_80_a2/img-master/img/' +
          '2024/05/06/07/08/09/444444444_p0_square1200.jpg';
      // A count changes in place, and by a new text node.
      list.children[0].querySelector('.count span').firstChild.data = '4';
      list.children[1].querySelector('.count span').textContent = '5';
      list.children[2].remove();
      history.pushState({}, '', '/artworks/444444444#big_1');
      window.scrollTo(0, 600);
    });
    // Let a sample see the scroll before the tap scrolls the title back.
    await sleep(400);
    await page.locator('#list .title').first().tap();
    await sleep(800);
    await page.evaluate(() => window.__menu.Record());
    await sleep(300);
    const text = captures(store)[0] || '';
    const cap = JSON.parse(text || 'null');
    const log = cap ? cap.log : [];
    const kinds = [...new Set(log.map((e) => e.k))];
    const srcChange = log.find((e) => e.k === 'attr' && e.a === 'src');
    const add = log.find((e) => e.k === 'add');
    const nav = log.find((e) => e.k === 'nav');
    const textChange = log.find((e) => e.k === 'text');
    const out = {
      chip: shown,
      chipGone: !(await chip(page)),
      kinds,
      leaks: leaks(text),
      srcChangeOnSnapshotImage: !!srcChange && /^0:\d+$/.test(srcChange.n),
      srcNew: srcChange && srcChange.v,
      addHasTree: !!add && !!add.tree && add.tree.t === 'div',
      text: textChange && [textChange.o, textChange.v],
      nav: nav && nav.u,
      pages: cap && cap.pages,
      leftover: leftovers(store),
      errors,
    };
    out.pass = ['start', 'add', 'attr', 'rm', 'text', 'text+', 'text-', 'nav',
      'scroll', 'tap', 'stop'].every((k) => kinds.includes(k)) &&
        out.chip && out.chipGone && out.leaks.length === 0 &&
        out.srcChangeOnSnapshotImage && out.addHasTree &&
        JSON.stringify(out.text) === '["3","4"]' &&
        /\/artworks\/1\d{8}#big_1$/.test(out.nav) && out.pages === 1 &&
        out.leftover.length === 0 && errors.length === 0;
    await ctx.close();
    return out;
  },

  // A full page load during a recording: it carries on in the new page and
  // keeps the stand-ins of the first.
  async c3_recording_across_load(browser) {
    const store = {};
    const {ctx, errors, tab, load} = await phone(browser, store);
    const page = await tab('/discovery');
    await page.evaluate(() => window.__menu.Record());
    await sleep(500);
    await page.goto('https://www.pixiv.net/artworks/123456789');
    await load(page);
    await sleep(600);
    const shown = await chip(page);
    await page.evaluate(() => window.__menu.Record());
    await sleep(300);
    const text = captures(store)[0] || '';
    const cap = JSON.parse(text || 'null');
    const ids = cap ? cap.snapshots.map((s) => {
      const link = [...nodes(s.tree)].find((n) => n.t === 'a' &&
          /^\/artworks\//.test((n.a || {}).href));
      return link && link.a.href;
    }) : [];
    const out = {
      chipAfterLoad: shown,
      pages: cap && cap.pages,
      kinds: cap ? [...new Set(cap.log.map((e) => e.k))] : [],
      sameStandIn: ids.length === 2 && ids[0] === ids[1],
      ids,
      leaks: leaks(text),
      leftover: leftovers(store),
      errors,
    };
    out.pass = out.chipAfterLoad && out.pages === 2 &&
        out.kinds.includes('load') && out.sameStandIn &&
        out.leaks.length === 0 && out.leftover.length === 0 &&
        errors.length === 0;
    await ctx.close();
    return out;
  },

  // A recording left behind (the tab was closed) is stored when the script
  // next starts, marked as interrupted.
  async c4_left_behind(browser) {
    const store = {};
    const first = await phone(browser, store);
    const a = await first.tab('/discovery');
    await a.evaluate(() => window.__menu.Record());
    await sleep(3500);
    await first.ctx.close();
    // As if 40 s had passed since it was last stored.
    store['rec:meta'].savedAt -= 40000;
    const second = await phone(browser, store);
    const b = await second.tab('/discovery');
    await sleep(300);
    const cap = JSON.parse(captures(store)[0] || 'null');
    const out = {
      stored: captures(store).length,
      stopped: cap && cap.stopped,
      snapshot: !!cap && !!cap.snapshots[0],
      leftover: leftovers(store),
      recordingAgain: await chip(b),
      errors: second.errors,
    };
    out.pass = out.stored === 1 && out.stopped === 'interrupted' &&
        out.snapshot && out.leftover.length === 0 && !out.recordingAgain &&
        out.errors.length === 0;
    await second.ctx.close();
    return out;
  },

  // The back-forward cache. A recording page restored takes over the state
  // another page of the tab stored meanwhile, and stops if the recording
  // ended there. A page restored without a recording carries on the one the
  // page before it was recording.
  async c5_back_forward_cache(browser) {
    const store = {};
    const {ctx, errors, tab} = await phone(browser, store);
    const page = await tab('/discovery');
    await page.evaluate(() => window.__menu.Record());
    await sleep(500);
    // Another page of the tab carried the recording on.
    await page.evaluate((restore) => {
      const m = JSON.parse(JSON.stringify(window.__store['rec:meta']));
      Object.assign(m, {owner: 'other', chunks: m.chunks + 2,
        events: m.events + 5, savedAt: Date.now(), snaps: m.snaps + 1});
      m.anon.id.push(['77777777', '100000099']);
      window.GM_setValue('rec:meta', m);
      eval(restore);
    }, RESTORE);
    await sleep(300);
    const owner = store['rec:meta'].owner;
    await page.evaluate(() => window.__menu.Record());
    await sleep(300);
    const cap = JSON.parse(captures(store)[0] || 'null');
    const tookOver = !!cap && cap.pages === 2 &&
        cap.log.some((e) => e.k === 'load' && e.restored);
    // The recording ended in another page.
    await page.evaluate(() => window.__menu.Record());
    await sleep(500);
    await page.evaluate((restore) => {
      window.GM_deleteValue('rec:meta');
      eval(restore);
    }, RESTORE);
    await sleep(300);
    const stoppedWhenEnded = !(await chip(page));
    // Not recording, restored after a page of the tab was recording.
    await page.evaluate((restore) => {
      window.GM_setValue('rec:meta', {
        id: 99, owner: 'other', startedAt: Date.now() - 1000,
        savedAt: Date.now(), page: '', snaps: 0, chunks: 0, events: 0,
        evEls: 0, dropped: 0, nextNew: 1, anon: null,
      });
      sessionStorage.setItem('pdsu-capture-left', '99');
      eval(restore);
    }, RESTORE);
    await sleep(300);
    const resumed = await chip(page);
    await page.evaluate(() => window.__menu.Record());
    await sleep(300);
    const out = {
      ownerTakenBack: owner !== 'other',
      tookOver,
      stoppedWhenEnded,
      resumed,
      resumedStored: !!store['cap:99'],
      errors,
    };
    out.pass = out.ownerTakenBack && out.tookOver && out.stoppedWhenEnded &&
        out.resumed && out.resumedStored && errors.length === 0;
    await ctx.close();
    return out;
  },

  // Other tabs: a second recording is refused while one runs, a tab opened
  // from the recording page does not join it, and a recording page that
  // was paused and finished meanwhile by another tab writes nothing more.
  async c6_other_tabs(browser) {
    const store = {};
    const {ctx, errors, tab, load, watch} = await phone(browser, store);
    const a = await tab('/discovery');
    await a.evaluate(() => window.__menu.Record());
    await sleep(500);
    const b = await tab('/ranking.php');
    await sleep(200);
    const toldB = await b.evaluate(() => window.__toasts.slice());
    await b.evaluate(() => window.__menu.Record());
    await sleep(300);
    const refused = !(await chip(b)) &&
        (await b.evaluate(() => window.__toasts.pop())).includes('another');
    // A tab opened from the recording page has a copy of its sessionStorage.
    const [c] = await Promise.all([
      ctx.waitForEvent('page'),
      a.evaluate(() => window.open('/discovery')),
    ]);
    watch(c);
    await c.waitForLoadState();
    await load(c);
    await sleep(300);
    const opened = await chip(c);
    await a.evaluate(() => window.__menu.Record());
    await sleep(300);
    const first = JSON.parse(captures(store)[0] || 'null');
    // A pauses; meanwhile B finds the recording stale and stores it.
    await a.evaluate(() => window.__menu.Record());
    await sleep(500);
    const id = store['rec:meta'].id;
    await b.evaluate(() => {
      const m = window.__store['rec:meta'];
      m.savedAt -= 40000;
      window.GM_setValue('rec:meta', m);
    });
    await sleep(100);
    await b.reload();
    await load(b);
    await sleep(300);
    const stored = store['cap:' + id];
    await sleep(3500);
    const out = {
      toldB,
      refused,
      openedTabJoined: opened,
      firstPages: first && first.pages,
      firstSnapshot: !!first && !!first.snapshots[0],
      pausedStopped: !(await chip(a)),
      unchanged: store['cap:' + id] === stored && !!stored,
      leftover: leftovers(store),
      errors,
    };
    out.pass = out.toldB.some((t) => t.includes('another')) && out.refused &&
        !out.openedTabJoined && out.firstPages === 1 && out.firstSnapshot &&
        out.pausedStopped && out.unchanged && out.leftover.length === 0 &&
        errors.length === 0;
    await ctx.close();
    return out;
  },

  // The list saves every capture in one file, with notes, both ways.
  async c7_save(browser) {
    const store = {};
    const {ctx, errors, tab} = await phone(browser, store);
    const page = await tab();
    await page.evaluate(() => window.__menu.Snapshot());
    await page.evaluate(() => window.__menu.Snapshot());
    await page.evaluate(() => window.__menu.Saved());
    const note = page.locator('.pdsu-cap-panel input').first();
    await note.fill('home page, logged in');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', {name: 'Save all', exact: true}).tap(),
    ]);
    const saved = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    await page.getByRole('button', {name: 'Save all (other way)'}).tap();
    const alt = await page.evaluate(() => window.__downloads[0]);
    const altJson = alt && JSON.parse(Buffer.from(
        alt.url.split(',')[1], 'base64').toString('utf8'));
    await page.getByRole('button', {name: 'Show as text'}).tap();
    const shown = await page.evaluate(() =>
      document.querySelector('.pdsu-cap-panel textarea').value.length);
    const own = JSON.stringify(saved.captures.map((c) => c.data));
    const out = {
      file: download.suggestedFilename(),
      format: saved.format,
      count: saved.captures.length,
      note: saved.captures[0].note,
      altCount: altJson && altJson.captures.length,
      shown,
      hasOwnUi: /pdsu-cap-(?:panel|toast)|pdsu-capture-css/.test(own),
      errors,
    };
    out.pass = /^pdsu-capture-all-\d{8}-\d{6}\.json$/.test(out.file) &&
        out.format === 'pdsu-capture/1' && out.count === 2 &&
        out.note === 'home page, logged in' && out.altCount === 2 &&
        out.shown > 1000 && !out.hasOwnUi && errors.length === 0;
    await ctx.close();
    return out;
  },

  // Cost on a long list: about 600 thumbnails, CPU slowed four times.
  async c8_cost(browser) {
    const store = {};
    const {ctx, errors, tab} = await phone(browser, store);
    const page = await tab();
    await page.evaluate(() => {
      const list = document.getElementById('list');
      const cell = list.firstElementChild;
      for (let i = 0; i < 600; i++) {
        const c = cell.cloneNode(true);
        c.querySelector('a').href = '/artworks/' + (90000000 + i);
        list.appendChild(c);
      }
    });
    const client = await ctx.newCDPSession(page);
    await client.send('Emulation.setCPUThrottlingRate', {rate: 4});
    const t0 = Date.now();
    await page.evaluate(() => window.__menu.Snapshot());
    const ms = Date.now() - t0;
    const text = captures(store)[0];
    const snap = JSON.parse(text);
    const out = {
      elements: snap.stats.elements, ms, kb: Math.round(text.length / 1024),
      leaks: leaks(text).concat(text.includes('90000000') ? ['90000000'] : []),
      errors,
    };
    out.pass = out.leaks.length === 0 && ms < 15000 && errors.length === 0;
    await ctx.close();
    return out;
  },
};

(async () => {
  const browser = await chromium.launch();
  const names = process.argv.slice(2).length ? process.argv.slice(2) :
      Object.keys(scenarios);
  let failed = 0;
  for (const name of names) {
    for (const key of Object.keys(scenarios).filter((k) =>
      k.startsWith(name))) {
      let result;
      try {
        result = await scenarios[key](browser);
      } catch (e) {
        result = {pass: false, threw: e.stack};
      }
      failed += result.pass ? 0 : 1;
      console.log((result.pass ? 'PASS ' : 'FAIL ') + key + '\n' +
          JSON.stringify(result, null, 1));
    }
  }
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exitCode = failed ? 1 : 0;
})();
