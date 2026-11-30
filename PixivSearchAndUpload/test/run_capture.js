// Scenarios for capture.user.js: what a snapshot keeps and replaces, the
// recording (also across a page load), and saving. Playwright Chromium, a
// phone page with touch, stub GM_* functions, a synthetic pixiv-like page.
//
//   node run_capture.js            every scenario
//   node run_capture.js c1 c3      some of them
const {chromium} = require('playwright');
const fs = require('fs');
const path = require('path');

// PDSU_CAPTURE=<file> runs the scenarios against another copy of the script.
const SCRIPT = fs.readFileSync(
    process.env.PDSU_CAPTURE || path.join(__dirname, 'capture.user.js'), 'utf8');
const PHONE = {
  viewport: {width: 360, height: 800}, hasTouch: true, isMobile: true,
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAC' +
    'hwGA60e6kgAAAABJRU5ErkJggg==',
    'base64');

// A long SVG path, which a capture cuts short.
const HEART = 'M16 4C9.4 4 4 9.4 4 16s5.4 12 12 12 12-5.4 12-12S22.6 4 16 ' +
    '4zm0 22c-5.5 0-10-4.5-10-10S10.5 6 16 6s10 4.5 10 10-4.5 10-10 10z';

// Values the synthetic page holds that must not reach a capture.
const SECRETS = [
  '123456789', '55555555', '111111111', '222222222', '333333333', '444444444',
  '0123456789abcdef0123456789abcdef', '2024/05/06/07/08/09',
  '2020/01/02/03/04/05', '初音ミク', '%E5%88%9D', '秘密', 'ArtistSecret',
  'AkaringoTestName', 'my secret search', 'token123', '999999',
  'akaringo_secret', 'secretname', 'secretquery', 'creatorsub',
  '2024-05-06', '2024/05/06',
];

// GM_* stubs. The store lives in window.__store, set by the page's first
// script from the Node side, and every write goes back to Node, so a store
// survives a page load as it does in a userscript manager.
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
`;

// A page shaped like the pixiv markup the main script is expected to meet,
// with something to hide in every place a capture looks.
function pageHtml(pathName, store) {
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
  return `<!doctype html><html lang="ja" data-theme="default"><head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta property="og:title" content="秘密のタイトル">
    <meta name="global-data" content='{"userData":{"id":"55555555",` +
    `"pixivId":"akaringo_secret","name":"AkaringoTestName"},"premium":false}'>
    <link rel="stylesheet" href="https://s.pximg.net/touch/build/app.abc123.css">
    <script>window.__store = ${JSON.stringify(store)};</script>
    <script>window.secret = "token123";</script>
    <title>秘密のタイトル - pixiv</title>
    </head><body style="margin:0">
    <div id="root">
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
        <time datetime="2024-05-06T07:08:09">2024/05/06</time>
        <a href="https://creatorsub.fanbox.cc/posts/999999">fanbox</a>
        <div data-user-name="akaringo_secret" data-gtm-label="thumbnail"></div>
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
 * Opens a page whose GM_* store is `store` (a plain object, kept in step).
 * `load` injects the script, as a manager does on every page load.
 */
async function open(browser, store, {urlPath = '/artworks/123456789',
  ctxOpts = PHONE} = {}) {
  const ctx = await browser.newContext(Object.assign({acceptDownloads: true},
      ctxOpts));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push('console: ' + m.text());
    }
  });
  await page.exposeFunction('__persist', (k, v) => {
    if (v === null) {
      delete store[k];
    } else {
      store[k] = JSON.parse(v);
    }
  });
  await page.addInitScript(STUBS);
  await page.route('**/*', (route) => {
    const req = route.request();
    if (req.resourceType() === 'document' &&
        req.url().startsWith('https://www.pixiv.net/')) {
      return route.fulfill({status: 200, contentType: 'text/html',
        body: pageHtml(new URL(req.url()).pathname, store)});
    }
    if (req.resourceType() === 'image') {
      return route.fulfill({status: 200, contentType: 'image/png', body: PNG});
    }
    return route.fulfill({status: 200, contentType: 'text/plain', body: ''});
  });
  const load = async () => {
    await page.addScriptTag({content: SCRIPT});
  };
  await page.goto('https://www.pixiv.net' + urlPath);
  await load();
  return {ctx, page, errors, load};
}

/** The stored capture strings, by capture number. */
function captures(store) {
  return Object.keys(store).filter((k) => k.startsWith('cap:'))
      .map((k) => store[k]);
}

/** Walks a capture tree. */
function* nodes(tree) {
  if (!tree || typeof tree !== 'object') {
    return;
  }
  yield tree;
  for (const c of tree.c || []) {
    yield* nodes(c);
  }
}

function leaks(text) {
  return SECRETS.filter((s) => text.includes(s));
}

const scenarios = {
  // A snapshot keeps structure and interface words, replaces every secret,
  // and keeps an artwork's link and image on the same stand-in ID.
  async c1_snapshot(browser) {
    const store = {};
    const {ctx, page, errors} = await open(browser, store);
    await page.evaluate(() => window.__menu.Snapshot());
    await sleep(200);
    const caps = captures(store);
    const text = caps[0] || '';
    const snap = JSON.parse(text || 'null');
    const all = snap ? [...nodes(snap.tree)] : [];
    const links = all.filter((n) => n.t === 'a' && n.a &&
        /^\/artworks\/\d+$/.test(n.a.href));
    const imgs = all.filter((n) => n.t === 'img');
    const firstId = links[0] && links[0].a.href.split('/').pop();
    const firstImg = links[0] && links[0].c.find((c) => c.t === 'img');
    const hashedImg = imgs.find((n) => /custom-thumb/.test(n.a.src));
    const header = all.find((n) => n.t === 'header');
    const out = {
      captures: caps.length,
      leaks: leaks(text),
      keptBadge: text.includes('"R-18"'),
      keptCount: text.includes('{"#":"3"}'),
      keptLike: text.includes('いいね！'),
      keptViewport: text.includes('width=device-width, initial-scale=1'),
      keptLabel: text.includes('"data-ga4-label":"thumbnail_link"'),
      rareTokenHashed: !text.includes('"data-user-name":"akaringo'),
      linkCount: links.length,
      sameIdOnImage: !!firstImg &&
          firstImg.a.src.includes('/' + firstId + '_p0_square1200.jpg'),
      pageIsArtwork: !!snap && /\/artworks\/\d{9}$/.test(snap.page),
      hashedFile: hashedImg && hashedImg.a.src.split('/').pop(),
      date: firstImg && firstImg.a.src.split('/img/')[1].slice(0, 19),
      hashedDate: hashedImg && hashedImg.a.src.split('/img/')[1].slice(0, 19),
      profileDate: (imgs.find((n) => /user-profile/.test(n.a.src)) ||
          {a: {src: '/img/'}}).a.src.split('/img/')[1].slice(0, 19),
      tagLink: (all.find((n) => n.t === 'a' && /\/tags\//.test(n.a.href)) ||
          {a: {}}).a.href,
      searchLink: (all.find((n) => n.t === 'a' && /search\?/.test(n.a.href)) ||
          {a: {}}).a.href,
      fanbox: (all.find((n) => n.t === 'a' && /fanbox/.test(n.a.href)) ||
          {a: {}}).a.href,
      title: snap && snap.env.title,
      headerFixed: !!header && header.s.p === 'fixed' && header.r[3] === 48,
      env: snap && {ua: !!snap.env.ua, inner: snap.env.inner,
        coarse: snap.env.media.pointerCoarse, manager: snap.env.manager},
      elements: snap && snap.stats.elements,
      errors,
    };
    out.pass = out.captures === 1 && out.leaks.length === 0 && out.keptBadge &&
        out.keptCount && out.keptLike && out.keptViewport && out.keptLabel &&
        out.rareTokenHashed && out.linkCount === 3 && out.sameIdOnImage &&
        out.pageIsArtwork &&
        /^1\d{8}-0{31}1_p0_custom1200\.jpg$/.test(out.hashedFile) &&
        /^2000\/01\/01\/00\/00\/0\d$/.test(out.date) &&
        out.date === out.hashedDate && out.date !== out.profileDate &&
        /^\/tags\/s\d+\/artworks$/.test(out.tagLink) &&
        /^\/search\?q=s\d+&s_mode=s_tag$/.test(out.searchLink) &&
        /^https:\/\/h\d+\.fanbox\.cc\/s\d+$/.test(out.fanbox) &&
        typeof out.title === 'object' && out.headerFixed &&
        out.env.coarse === true && errors.length === 0;
    await ctx.close();
    return out;
  },

  // A recording logs what the main script must know: added and removed
  // thumbnails, a reused image, navigation, scrolling and taps.
  async c2_recording(browser) {
    const store = {};
    const {ctx, page, errors} = await open(browser, store,
        {urlPath: '/discovery'});
    await page.evaluate(() => window.__menu.Record());
    await sleep(300);
    const chip = await page.evaluate(() =>
      !!document.querySelector('.pdsu-cap-chip'));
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
      list.children[2].remove();
      history.pushState({}, '', '/artworks/444444444');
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
    const out = {
      chip,
      chipGone: await page.evaluate(() =>
        !document.querySelector('.pdsu-cap-chip')),
      kinds,
      leaks: leaks(text),
      srcChangeOnSnapshotImage: !!srcChange && /^0:\d+$/.test(srcChange.n),
      srcNew: srcChange && srcChange.v,
      addHasTree: !!add && !!add.tree && add.tree.t === 'div',
      nav: nav && nav.u,
      pages: cap && cap.pages,
      leftover: Object.keys(store).filter((k) => k.startsWith('rec:')),
      errors,
    };
    out.pass = ['start', 'add', 'attr', 'rm', 'nav', 'scroll', 'tap', 'stop']
        .every((k) => kinds.includes(k)) && out.chip && out.chipGone &&
        out.leaks.length === 0 && out.srcChangeOnSnapshotImage &&
        out.addHasTree && /\/artworks\/1\d{8}$/.test(out.nav) &&
        out.pages === 1 && out.leftover.length === 0 && errors.length === 0;
    await ctx.close();
    return out;
  },

  // A full page load during a recording: it carries on in the new page and
  // keeps the stand-ins of the first.
  async c3_recording_across_load(browser) {
    const store = {};
    const {ctx, page, errors, load} = await open(browser, store,
        {urlPath: '/discovery'});
    await page.evaluate(() => window.__menu.Record());
    await sleep(3500);
    await page.goto('https://www.pixiv.net/artworks/123456789');
    await load();
    await sleep(600);
    const chip = await page.evaluate(() =>
      !!document.querySelector('.pdsu-cap-chip'));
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
      chipAfterLoad: chip,
      pages: cap && cap.pages,
      kinds: cap ? [...new Set(cap.log.map((e) => e.k))] : [],
      sameStandIn: ids.length === 2 && ids[0] === ids[1],
      ids,
      leaks: leaks(text),
      errors,
    };
    out.pass = out.chipAfterLoad && out.pages === 2 &&
        out.kinds.includes('load') && out.sameStandIn &&
        out.leaks.length === 0 && errors.length === 0;
    await ctx.close();
    return out;
  },

  // A recording left behind (the tab was closed) is stored when the script
  // next starts, marked as interrupted.
  async c4_left_behind(browser) {
    const store = {};
    const first = await open(browser, store, {urlPath: '/discovery'});
    await first.page.evaluate(() => window.__menu.Record());
    await sleep(3500);
    await first.ctx.close();
    // As if 40 s had passed since it was last stored.
    store['rec:meta'].savedAt -= 40000;
    const second = await open(browser, store, {urlPath: '/discovery'});
    await sleep(300);
    const info = Object.keys(store).filter((k) => k.startsWith('capi:'))
        .map((k) => store[k]);
    const cap = JSON.parse(captures(store)[0] || 'null');
    const out = {
      stored: info.length,
      stopped: cap && cap.stopped,
      leftover: Object.keys(store).filter((k) => k.startsWith('rec:')),
      recordingAgain: await second.page.evaluate(() =>
        !!document.querySelector('.pdsu-cap-chip')),
      errors: second.errors,
    };
    out.pass = out.stored === 1 && out.stopped === 'interrupted' &&
        out.leftover.length === 0 && !out.recordingAgain &&
        out.errors.length === 0;
    await second.ctx.close();
    return out;
  },

  // A page restored from the back-forward cache takes over the state that
  // another page stored meanwhile, and stops if the recording ended there.
  async c4b_back_forward_cache(browser) {
    const store = {};
    const {ctx, page, errors} = await open(browser, store,
        {urlPath: '/discovery'});
    await page.evaluate(() => window.__menu.Record());
    await sleep(3500);
    // Another page carried the recording on: two more chunks, a later save
    // and one more stand-in.
    await page.evaluate(() => {
      const m = JSON.parse(JSON.stringify(window.__store['rec:meta']));
      m.chunks += 2;
      m.events += 5;
      m.savedAt = Date.now();
      m.snaps += 1;
      m.anon.id.push(['77777777', '100000099']);
      window.GM_setValue('rec:meta', m);
      window.dispatchEvent(new PageTransitionEvent('pageshow',
          {persisted: true}));
    });
    await sleep(300);
    const chunksBefore = store['rec:meta'].chunks;
    await page.evaluate(() => window.__menu.Record());
    await sleep(300);
    const cap = JSON.parse(captures(store)[0] || 'null');
    const restored = cap && cap.log.find((e) => e.k === 'load' && e.restored);
    // Ended elsewhere: a second recording, then its meta disappears.
    await page.evaluate(() => window.__menu.Record());
    await sleep(3500);
    await page.evaluate(() => {
      window.GM_deleteValue('rec:meta');
      window.dispatchEvent(new PageTransitionEvent('pageshow',
          {persisted: true}));
    });
    await sleep(300);
    const out = {
      chunksBefore,
      restored: !!restored,
      pages: cap && cap.pages,
      chipGoneWhenEndedElsewhere: await page.evaluate(() =>
        !document.querySelector('.pdsu-cap-chip')),
      errors,
    };
    out.pass = out.chunksBefore >= 3 && out.restored && out.pages === 2 &&
        out.chipGoneWhenEndedElsewhere && errors.length === 0;
    await ctx.close();
    return out;
  },

  // The list saves every capture in one file, with notes, both ways.
  async c5_save(browser) {
    const store = {};
    const {ctx, page, errors} = await open(browser, store);
    await page.evaluate(() => window.__menu.Snapshot());
    await page.evaluate(() => window.__menu.Snapshot());
    await page.evaluate(() => window.__menu.Saved());
    const note = page.locator('.pdsu-cap-panel input').first();
    await note.fill('home page, logged in');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', {name: 'Save all', exact: true}).tap(),
    ]);
    const file = await download.path();
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    await page.getByRole('button', {name: 'Save all (other way)'}).tap();
    const alt = await page.evaluate(() => window.__downloads[0]);
    const altJson = alt && JSON.parse(Buffer.from(
        alt.url.split(',')[1], 'base64').toString('utf8'));
    await page.getByRole('button', {name: 'Show as text'}).tap();
    const shown = await page.evaluate(() =>
      document.querySelector('.pdsu-cap-panel textarea').value.length);
    const own = JSON.stringify(saved.captures.map((c) => c.data));
    const snapshotHasPanel = /pdsu-cap-(?:panel|toast)|pdsu-capture-css/
        .test(own);
    const out = {
      file: download.suggestedFilename(),
      format: saved.format,
      count: saved.captures.length,
      note: saved.captures[0].note,
      kinds: saved.captures.map((c) => c.data.kind),
      altName: alt && alt.name,
      altCount: altJson && altJson.captures.length,
      shown,
      snapshotHasPanel,
      errors,
    };
    out.pass = /^pdsu-capture-all-\d{8}-\d{6}\.json$/.test(out.file) &&
        out.format === 'pdsu-capture/1' && out.count === 2 &&
        out.note === 'home page, logged in' && out.altCount === 2 &&
        out.shown > 1000 && !out.snapshotHasPanel && errors.length === 0;
    await ctx.close();
    return out;
  },

  // Cost on a long list: about 600 thumbnails, CPU slowed four times.
  async c6_cost(browser) {
    const store = {};
    const {ctx, page, errors} = await open(browser, store);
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
    const key = Object.keys(scenarios).find((k) => k.startsWith(name));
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
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exitCode = failed ? 1 : 0;
})();
