// X's web app as of December 2026: no data-testid anywhere. A timeline tweet is
// div[role=article] > article[role=none]; the focal tweet of a tweet's page is
// div[tabindex=-1] > article; media links carry data-engagement-action="media",
// the action row's buttons data-engagement-action="reply|retweet|like|…"; the
// time is a link with an id ending in "-time"; a quoted tweet is an <article>
// inside div[data-slot=embedded-tweet-frame][role=link]. Built after the
// server-rendered markup of x.com (logged out, mobile).
// node run_markup2026.js [variant[,variant...]] [scenario[,scenario...]]
const {chromium, newPage, inject, sleep} = require('./h.js');

const variants = (process.argv[2] || 'current').split(',');
const only = process.argv[3] ? process.argv[3].split(',') : null;

// Adds window.mkNew({id, hashes, quote, focal, timeLink, user}) to the page.
async function setup(page) {
  await page.evaluate(() => {
    const media = (user, id, hashes) => hashes.map((h, i) =>
      `<div class="relative" style="display:inline-block;width:150px;height:100px">` +
      `<div data-slot="xds-context-menu-trigger" style="width:100%;height:100%">` +
      `<a aria-label="Image" data-engagement-action="media" ` +
      `href="/${user}/status/${id}/photo/${i + 1}" style="display:block;width:100%;height:100%">` +
      `<img alt="Image" src="https://pbs.twimg.com/media/${h}?format=jpg&name=small" ` +
      `style="width:100%;height:100%"></a></div></div>`).join('');
    // A video, or with gif a GIF: no link, the <video> two levels down. A
    // video's tile is div[role=group][aria-label=Video], a GIF's a plain div.
    // The overlay with the play button sits above the video, inside an
    // isolated z-0 layer.
    const videoTile = (kind) => {
      const thumb = kind === 'gif' ?
        'https://pbs.twimg.com/tweet_video_thumb/GV1?format=jpg&name=small' :
        'https://pbs.twimg.com/amplify_video_thumb/77/img/V1?format=jpg&name=small';
      const role = kind === 'gif' ? '' : ' role="group" aria-label="Video"';
      return `<div class="relative overflow-hidden"><div${role} class="w-full">` +
        `<div class="relative isolate z-0 flex aspect-video" ` +
        `style="position:relative;isolation:isolate;z-index:0;width:300px;height:170px">` +
        `<video poster="${thumb}" muted playsinline style="width:100%;height:100%"></video>` +
        `<div data-slot="xds-context-menu-trigger" style="position:absolute;inset:0">` +
        `<div style="display:contents"><button tabindex="-1" aria-label="Play" aria-hidden="true" ` +
        `class="xplay" style="position:absolute;inset:0;z-index:0"></button></div>` +
        `<div style="pointer-events:none;position:absolute;inset:0;z-index:10">` +
        `<img alt="Video thumbnail" src="${thumb}" style="position:absolute;inset:0;` +
        `width:100%;height:100%"></div></div></div></div></div>`;
    };
    window.mkNew = ({id, hashes = [], video = null, quote = null, focal = false,
      timeLink = true, user = 'u'}) => {
      const rid = 'r' + id;
      const time = timeLink ?
        `<a id="${rid}-time" href="/${user}/status/${id}" data-base-ui-tooltip-trigger="">6h</a>` :
        `<span id="${rid}-time">6h</span>`;
      const quoted = quote ?
        `<div data-slot="embedded-tweet-frame" role="link" tabindex="0">` +
        `<article><div><a id="q${quote.id}-time" href="/q/status/${quote.id}">1d</a>` +
        `<div>${media('q', quote.id, quote.hashes || [])}` +
        `${quote.video ? videoTile(quote.video) : ''}</div></div></article></div>` : '';
      const body =
        `<div class="flex gap-2"><div data-post-avatar="true"></div>` +
        `<div class="flex min-w-0 flex-1 flex-col gap-3">` +
        `<div><a href="/${user}"><div dir="auto">Name</div></a> ${time}</div>` +
        `<div dir="auto"><span>text</span></div>` +
        `<div id="${rid}-attachments"><div>${media(user, id, hashes)}</div>` +
        `${video ? videoTile(video) : ''}${quoted}</div>` +
        `<div class="@container"><div role="group" aria-label="counts" id="${rid}-counts" ` +
        `style="display:flex;justify-content:space-between">` +
        `<div data-engagement-action="reply"><a aria-label="Reply" href="/${user}/status/${id}">r</a></div>` +
        `<div data-engagement-action="retweet"><a aria-label="Repost" href="#">rt</a></div>` +
        `<div data-engagement-action="like"><button type="button" aria-label="Like">like</button></div>` +
        `<div data-engagement-action="generic"><a href="#">views</a></div>` +
        `<div><div><span data-engagement-action="bookmark"><a href="#">bm</a></span></div>` +
        `<button data-engagement-action="share" type="button">share</button></div>` +
        `</div></div></div></div>`;
      const outer = document.createElement('div');
      outer.id = 'c' + id;
      if (focal) {
        outer.setAttribute('tabindex', '-1');
        outer.innerHTML = `<article id="t${id}">${body}</article>`;
      } else {
        outer.setAttribute('role', 'article');
        outer.setAttribute('tabindex', '0');
        outer.innerHTML = `<a aria-hidden="true" href="/${user}/status/${id}" tabindex="-1"></a>` +
          `<article role="none" id="t${id}">${body}</article>`;
      }
      document.getElementById('root').appendChild(outer);
      return outer;
    };
    window.view = (id) => {
      const a = document.getElementById('t' + id);
      if (!a) {
        return null;
      }
      const bar = a.querySelector('.xdsu-bar');
      return {
        tweetId: a.dataset.xdsuTweetId || null,
        states: [...a.querySelectorAll('.xdsu-bar .xdsu-bar-seg')].map((s) => s.dataset.state),
        btns: a.querySelectorAll('.xdsu-upload-btn').length,
        barBeforeGroup: !!(bar && bar.nextElementSibling &&
          bar.nextElementSibling.matches('[role="group"]')),
        innerMarked: [...a.querySelectorAll('article')].some((q) => q.dataset.xdsuTweetId),
      };
    };
  });
}

const posts = (u) => {
  if (u.includes('status/2001')) {
    return {body: JSON.stringify([{id: 11, source: 'https://x.com/u/status/2001'}])};
  }
  if (u.includes('status/2003')) {
    return {body: JSON.stringify([{id: 13, source: 'https://x.com/u/status/2003'}])};
  }
  if (u.includes('status/2005')) {
    return {body: JSON.stringify([{id: 15, source: 'https://x.com/u/status/2005'}])};
  }
  if (u.includes('status/3001')) {
    return {body: JSON.stringify([{id: 31, source: 'https://x.com/u/status/3001'}])};
  }
  return {body: '[]'};
};

async function finish(page, errors, pass, detail) {
  const reqs = await page.evaluate(() => window.__reqs);
  const errs = errors.filter((e) => !e.includes('Failed to load resource'));
  await page.context().close();
  return {pass: pass && !errs.length,
    detail: `${detail} | reqs(${reqs.length})=${JSON.stringify(reqs)}` +
      (errs.length ? ` | errors=${JSON.stringify(errs)}` : '')};
}

// The current app is styled with Tailwind, whose base layer makes every
// element border-box and zeroes margins and paddings. Rules the script adds
// are unlayered, so they win where they say something.
const PREFLIGHT = '@layer base { *, ::before, ::after { box-sizing: border-box; ' +
  'margin: 0; padding: 0; border: 0 solid; } img { display: block; max-width: 100%; ' +
  'height: auto; } }';

// A profile's photo grid as the phone shows it (from the probe of 2026-12-17):
// div[role=list] > div[role=listitem] > div[role=link] > a[aria-hidden] (the
// tweet) + a (the photo) > span "View media" + img.
async function addGrid(page, ids) {
  await page.evaluate(({ids, css}) => {
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
    const list = document.createElement('div');
    list.setAttribute('role', 'list');
    list.style.cssText = 'display:grid;grid-template-columns:repeat(3,115px);gap:4px';
    list.innerHTML = ids.map((id, i) =>
      `<div role="listitem" style="width:115px;height:115px">` +
      `<div role="link" tabindex="0" style="position:relative;width:100%;height:100%">` +
      `<a tabindex="-1" aria-hidden="true" href="/u/status/${id}" ` +
      `style="position:absolute;inset:0"></a>` +
      `<a href="/u/status/${id}/photo/1" style="position:relative;display:block;width:100%;height:100%">` +
      `<span style="position:absolute;width:1px;height:1px;overflow:hidden">View media</span>` +
      `<div><img src="https://pbs.twimg.com/media/G${i}X?format=jpg&name=medium" ` +
      `style="width:115px;height:115px"></div></a></div></div>`).join('');
    document.getElementById('root').appendChild(list);
  }, {ids, css: PREFLIGHT});
}

const S = {
  // Photo grid on the current app: every tile resolves, and the state inside
  // each tile's bar is visible (Tailwind's border-box must not squash it).
  async n_grid(browser, v) {
    const {page, errors} = await newPage(browser, {urlPath: '/u/media'});
    await page.evaluate(() => {
      window.__responder = (u) => (u.includes('/u/status/*') ?
        {body: JSON.stringify([{id: 77, source: 'https://x.com/u/status/6005'}])} :
        {body: '[]'});
    });
    const ids = Array.from({length: 18}, (_, i) => String(6000 + i));
    await addGrid(page, ids);
    await inject(page, v);
    await sleep(6000);
    const r = await page.evaluate(() => [...document.querySelectorAll('.xdsu-grid-bar .xdsu-bar-seg')]
        .map((s) => ({state: s.dataset.state, h: Math.round(s.getBoundingClientRect().height),
          y: Math.round(s.getBoundingClientRect().top)})));
    const onScreen = r.filter((x) => x.y < 800);
    const found = r.filter((x) => x.state === 'found').length;
    const pass = r.length === 18 && found === 1 &&
      onScreen.every((x) => x.state === 'found' || x.state === 'missing') &&
      r.every((x) => x.h >= 4);
    const sum = {};
    r.forEach((x) => (sum[`${x.state}/h${x.h}`] = (sum[`${x.state}/h${x.h}`] || 0) + 1));
    return finish(page, errors, pass, JSON.stringify(sum));
  },

  // Timeline: found, missing, a partly posted 4-image tweet, and a tweet that
  // quotes another tweet with an image (the quote's image is not this tweet's).
  async n_timeline(browser, v) {
    const {page, errors} = await newPage(browser);
    await setup(page);
    await page.evaluate((src) => {
      window.__responder = new Function('u', `return (${src})(u);`);
      window.mkNew({id: '2001', hashes: ['NA1']});
      window.mkNew({id: '2002', hashes: ['NB1']});
      window.mkNew({id: '2003', hashes: ['NC1', 'NC2', 'NC3', 'NC4']});
      window.mkNew({id: '2004', hashes: ['ND1'], quote: {id: '9999', hashes: ['NQ1']}});
    }, posts.toString());
    await inject(page, v);
    await sleep(3000);
    const r = await page.evaluate(() => ['2001', '2002', '2003', '2004'].map(window.view));
    const reqs = await page.evaluate(() => window.__reqs.join(' '));
    const pass = r.every((x) => x && x.barBeforeGroup && !x.innerMarked) &&
      r[0].tweetId === '2001' && r[0].states.join() === 'found' && r[0].btns === 1 &&
      r[1].states.join() === 'missing' &&
      r[2].states.join() === 'foundWeak,foundWeak,foundWeak,foundWeak' && r[2].btns === 4 &&
      r[3].tweetId === '2004' && r[3].states.length === 1 && r[3].btns === 1 &&
      !reqs.includes('9999') && !reqs.includes('NQ1');
    return finish(page, errors, pass, JSON.stringify(r));
  },

  // A tweet's own page: the focal tweet sits in div[tabindex=-1] > article.
  async n_focal(browser, v) {
    const {page, errors} = await newPage(browser, {urlPath: '/u/status/3001'});
    await setup(page);
    await page.evaluate((src) => {
      window.__responder = new Function('u', `return (${src})(u);`);
      window.mkNew({id: '3001', hashes: ['NF1'], focal: true});
    }, posts.toString());
    await inject(page, v);
    await sleep(2500);
    const r = await page.evaluate(() => window.view('3001'));
    const pass = r.tweetId === '3001' && r.states.join() === 'found' && r.btns === 1 &&
      r.barBeforeGroup;
    return finish(page, errors, pass, JSON.stringify(r));
  },

  // The focal tweet without any status link falls back to the page URL.
  async n_focal_no_link(browser, v) {
    const {page, errors} = await newPage(browser, {urlPath: '/u/status/3001'});
    await setup(page);
    await page.evaluate((src) => {
      window.__responder = new Function('u', `return (${src})(u);`);
      const c = window.mkNew({id: '3001', hashes: ['NF1'], focal: true, timeLink: false});
      // No status link at all: the reply link and the photo link point elsewhere.
      c.querySelectorAll('a[href*="/status/"]').forEach((a) => a.setAttribute('href', '#x'));
    }, posts.toString());
    await inject(page, v);
    await sleep(2500);
    const r = await page.evaluate(() => window.view('3001'));
    const pass = r.tweetId === '3001' && r.states.join() === 'found';
    return finish(page, errors, pass, JSON.stringify(r));
  },

  // The upload button on the third of four photos opens that image with the
  // tweet as ref, and the click does not reach X's media link.
  async n_upload(browser, v) {
    const {page, errors} = await newPage(browser);
    await setup(page);
    await page.evaluate(() => {
      window.__responder = () => ({body: '[]'});
      window.mkNew({id: '2003', hashes: ['NC1', 'NC2', 'NC3', 'NC4']});
      window.__mediaClicks = 0;
      document.querySelectorAll('[data-engagement-action="media"]').forEach((a) =>
        a.addEventListener('click', (e) => {
          window.__mediaClicks++;
          e.preventDefault();
        }));
    });
    await inject(page, v);
    await sleep(1500);
    await page.locator('#t2003 .xdsu-upload-btn').nth(2).tap();
    await sleep(400);
    const r = await page.evaluate(() => ({opened: window.__opened, media: window.__mediaClicks}));
    const url = decodeURIComponent(r.opened[0] || '');
    const pass = r.opened.length === 1 && url.includes('pbs.twimg.com/media/NC3?format=jpg&name=orig') &&
      url.includes('ref=https://x.com/u/status/2003') && r.media === 0;
    return finish(page, errors, pass, JSON.stringify(r));
  },

  // Videos and GIFs have no link: the tile is the element two levels above the
  // <video>. Each gets a segment and a button, a photo and a video in one
  // tweet get one each, and a quoted tweet's video gets none. The button sits
  // above the video's overlay, uploads the whole tweet, and its tap does not
  // reach the play button.
  async n_video(browser, v) {
    const {page, errors} = await newPage(browser);
    await setup(page);
    await page.evaluate((src) => {
      window.__responder = new Function('u', `return (${src})(u);`);
      window.mkNew({id: '2005', video: 'video'});
      window.mkNew({id: '2006', video: 'gif'});
      window.mkNew({id: '2007', hashes: ['NM1'], video: 'video'});
      window.mkNew({id: '2008', hashes: ['NX1'], quote: {id: '9998', video: 'video'}});
      window.__plays = 0;
      document.querySelectorAll('.xplay').forEach((b) =>
        b.addEventListener('click', () => window.__plays++));
    }, posts.toString());
    await inject(page, v);
    await sleep(3000);
    const r = await page.evaluate(() => ['2005', '2006', '2007', '2008'].map(window.view));
    const onTop = await page.evaluate(() => {
      const b = document.querySelector('#t2005 .xdsu-upload-btn');
      if (!b) {
        return false;
      }
      const box = b.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return !!hit && b.contains(hit);
    });
    if (r[0] && r[0].btns) {
      await page.locator('#t2005 .xdsu-upload-btn').tap();
      await sleep(400);
    }
    const tap = await page.evaluate(() => ({opened: window.__opened, plays: window.__plays}));
    const url = decodeURIComponent(tap.opened[0] || '');
    const reqs = await page.evaluate(() => window.__reqs.join(' '));
    const pass = r.every((x) => x && x.barBeforeGroup) &&
      r[0].states.join() === 'found' && r[0].btns === 1 &&
      r[1].states.join() === 'missing' && r[1].btns === 1 &&
      r[2].states.length === 2 && r[2].btns === 2 &&
      r[3].states.length === 1 && r[3].btns === 1 && !reqs.includes('9998') &&
      onTop && tap.opened.length === 1 && url.includes('url=https://x.com/u/status/2005') &&
      !url.includes('pbs.twimg.com') && tap.plays === 0;
    return finish(page, errors, pass, JSON.stringify({r, onTop, tap}));
  },

  // Like (a button inside div[data-engagement-action=like]) re-checks the tweet.
  async n_like(browser, v) {
    const {page, errors} = await newPage(browser);
    await setup(page);
    await page.evaluate(() => {
      window.__responder = () => ({body: '[]'});
      window.mkNew({id: '2002', hashes: ['NB1']});
    });
    await inject(page, v);
    await sleep(2500);
    const before = await page.evaluate(() => window.__reqs.filter((q) => q.includes('2002')).length);
    await page.locator('#t2002 [data-engagement-action="like"] button').click();
    await sleep(1500);
    const after = await page.evaluate(() => window.__reqs.filter((q) => q.includes('2002')).length);
    return finish(page, errors, before === 1 && after === 2, `tweet lookups ${before} -> ${after}`);
  },

  // X's L shortcut while the timeline item (the element around the article)
  // has the focus re-checks that tweet.
  async n_like_key(browser, v) {
    const {page, errors} = await newPage(browser);
    await setup(page);
    await page.evaluate(() => {
      window.__responder = () => ({body: '[]'});
      window.mkNew({id: '2002', hashes: ['NB1']});
    });
    await inject(page, v);
    await sleep(2500);
    const before = await page.evaluate(() => window.__reqs.filter((q) => q.includes('2002')).length);
    await page.evaluate(() => document.getElementById('c2002').focus());
    await page.keyboard.press('l');
    await sleep(1500);
    const after = await page.evaluate(() => window.__reqs.filter((q) => q.includes('2002')).length);
    return finish(page, errors, before === 1 && after === 2, `tweet lookups ${before} -> ${after}`);
  },

  // L while the focus is inside a quoted tweet re-checks the tweet around it.
  async n_like_key_quote(browser, v) {
    const {page, errors} = await newPage(browser);
    await setup(page);
    await page.evaluate(() => {
      window.__responder = () => ({body: '[]'});
      window.mkNew({id: '2004', hashes: ['ND1'], quote: {id: '9999', hashes: ['NQ1']}});
    });
    await inject(page, v);
    await sleep(2500);
    const before = await page.evaluate(() => window.__reqs.filter((q) => q.includes('2004')).length);
    await page.evaluate(() => document.getElementById('q9999-time').focus());
    await page.keyboard.press('l');
    await sleep(1500);
    const r = await page.evaluate(() => ({
      after: window.__reqs.filter((q) => q.includes('2004')).length,
      quoted: window.__reqs.filter((q) => q.includes('9999')).length}));
    return finish(page, errors, before === 1 && r.after === 2 && r.quoted === 0,
        `tweet lookups ${before} -> ${r.after}, quoted ${r.quoted}`);
  },

  // The look of 2.3.0 under X's base styles. The tweet's bar takes X's theme
  // colours where the page defines them; what sits on a photo (the button's
  // ring, the grid bar) keeps its own bright colours on its own dark backing.
  async n_design(browser, v) {
    const {page, errors} = await newPage(browser, {urlPath: '/u/media'});
    await setup(page);
    await page.evaluate(({src, css}) => {
      const st = document.createElement('style');
      st.textContent = css + ' :root { --x-green-600: #31c88e; --x-red-500: #f4212e; }';
      document.head.appendChild(st);
      window.__responder = new Function('u', `return (${src})(u);`);
      window.mkNew({id: '2001', hashes: ['NA1']});
      window.mkNew({id: '2002', hashes: ['NB1']});
    }, {src: posts.toString(), css: PREFLIGHT});
    await addGrid(page, ['6000']);
    await inject(page, v);
    await sleep(3500);
    const r = await page.evaluate(() => {
      const cs = (sel) => {
        const el = document.querySelector(sel);
        return el ? getComputedStyle(el) : null;
      };
      const box = (sel) => {
        const b = document.querySelector(sel).getBoundingClientRect();
        return [Math.round(b.width), Math.round(b.height)];
      };
      const btn = cs('#t2002 .xdsu-upload-btn');
      const foundBtn = cs('#t2001 .xdsu-upload-btn');
      return {
        btn: box('#t2002 .xdsu-upload-btn'), radius: parseFloat(btn.borderTopLeftRadius),
        blur: btn.backdropFilter || btn.webkitBackdropFilter,
        seg: box('#t2001 .xdsu-bar-seg'), segRadius: parseFloat(cs('#t2001 .xdsu-bar-seg').borderTopLeftRadius),
        found: cs('#t2001 .xdsu-bar-seg').backgroundColor,
        missing: cs('#t2002 .xdsu-bar-seg').boxShadow,
        ring: foundBtn.boxShadow,
        gridSeg: box('.xdsu-grid-bar .xdsu-bar-seg'),
        gridBack: cs('.xdsu-grid-bar').backgroundColor,
        gridMissing: cs('.xdsu-grid-bar .xdsu-bar-seg').boxShadow,
      };
    });
    const pass = r.btn[0] === r.btn[1] && r.radius >= r.btn[0] / 2 && /blur/.test(r.blur) &&
      r.seg[1] === 6 && r.segRadius >= 3 &&
      r.found === 'rgb(49, 200, 142)' && r.missing.includes('rgb(244, 33, 46)') &&
      r.ring.includes('rgb(49, 200, 142)') &&
      r.gridSeg[1] === 6 && r.gridBack === 'rgba(0, 0, 0, 0.8)' &&
      r.gridMissing.includes('rgb(244, 33, 46)');
    return finish(page, errors, pass, JSON.stringify(r));
  },
};

(async () => {
  const browser = await chromium.launch();
  for (const v of variants) {
    console.log(`\n### ${v}`);
    for (const [name, fn] of Object.entries(S)) {
      if (only && !only.includes(name)) {
        continue;
      }
      let res;
      try {
        res = await fn(browser, v);
      } catch (e) {
        res = {pass: false, detail: 'HARNESS-ERROR ' + e.message.split('\n')[0]};
      }
      console.log(`${res.pass ? 'PASS' : 'FAIL'}  ${name}\n      ${res.detail}`);
    }
  }
  await browser.close();
})();
