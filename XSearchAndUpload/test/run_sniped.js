// Danbooru's upload page: the notice when someone else posts the file first and the block of a
// pixel-perfect duplicate, for uploads from X, and everything the script stays out of there.
// node run_sniped.js [variant,..] [scenario,..]
const {chromium, newPage, inject, sleep, withTimeout, DESKTOP} = require('./h.js');
const variants = (process.argv[2] || 'current').split(',');
const only = process.argv[3] ? process.argv[3].split(',') : null;

const DANBOORU = 'https://danbooru.donmai.us';
// What Danbooru fills in as the source of a post uploaded from a tweet.
const FROM_X = 'https://x.com/someone/status/1234567890';
const ASSET = 777;

// Danbooru's page for posting one uploaded file, cut down to what the script reads. The structure
// is UploadPostComponent's in the Danbooru source
// (app/components/upload_post_component/upload_post_component.html.erb at bbd9f40): the container
// names the media asset, and the form, which is the post's, holds its source.
// `warning` is the badge drawn with the page: a pixel-perfect duplicate's, or by default the one
// Danbooru keeps hidden until it has found a similar image.
const SIMILAR = '<a class="upload-duplicate-warning button-danger button-xs hidden" href="#">Duplicate</a>';
const IDENTICAL = '<a class="upload-pixel-perfect-duplicate-warning button-danger button-xs" href="/posts/5">'
  + 'Pixel-Perfect Duplicate</a>';
const uploadPage = (source, asset = String(ASSET), warning = SIMILAR) =>
  `<div id="c-uploads"><div id="a-show"><div class="upload-container" data-media-asset-id="${asset}">`
  + `<div class="upload-image-container"><div class="upload-warning-badges inline-block">${warning}</div></div>`
  + '<div class="upload-edit-container"><form id="form" class="upload-form" action="/posts" method="post">'
  + `<input type="hidden" name="media_asset_id" value="${asset}">`
  + `<input type="text" name="post[source]" id="post_source" value="${source}">`
  + '<input type="submit" value="Post"></form></div></div></div></div>';

// Opens the upload page of a file from `source`. window.__post is the post the media asset has
// become (null: none yet); window.__urls the addresses asked for; window.__menus the menu entries.
async function open(browser, v, source, {body = null, ctxOpts = {}, post = null} = {}) {
  const r = await newPage(browser, {origin: DANBOORU, urlPath: '/uploads/4321', ctxOpts});
  await r.page.evaluate(({html, post, asset}) => {
    document.getElementById('root').innerHTML = html;
    window.__post = post;
    window.__urls = [];
    window.__menus = [];
    window.GM_registerMenuCommand = (name) => window.__menus.push(name);
    const orig = window.GM_xmlhttpRequest;
    window.GM_xmlhttpRequest = (d) => {
      window.__urls.push(d.url);
      orig(d);
    };
    window.__responder = () => ({
      body: JSON.stringify(window.__post === null ? {id: asset} : {id: asset, post: {id: window.__post}}),
    });
    window.setHidden = (hidden) => {
      Object.defineProperty(document, 'hidden', {configurable: true, get: () => hidden});
      Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => (hidden ? 'hidden' : 'visible')});
      document.dispatchEvent(new Event('visibilitychange'));
    };
  }, {html: body === null ? uploadPage(source) : body, post, asset: ASSET});
  await inject(r.page, v);
  await sleep(600);
  return r;
}

// The notice shown, if one is: its words and where its link goes.
const notice = (page) => page.evaluate(() => {
  const el = document.querySelector('.xdsu-sniped');
  const link = el && el.querySelector('a');
  return el ? {text: link ? link.textContent : el.textContent, href: link ? link.href : null} : null;
});

async function fin(r, pass, extra = '') {
  const urls = await r.page.evaluate(() => window.__urls);
  const unh = await r.page.evaluate(() => window.__unhandled);
  const errs = r.errors.filter((e) => !e.includes('Failed to load resource'));
  await r.page.context().close();
  return {pass: pass && !errs.length && !unh.length,
    detail: `${extra} | asked(${urls.length})=${JSON.stringify([...new Set(urls)])}`
      + (unh.length ? ` | unhandled=${JSON.stringify(unh)}` : '') + (errs.length ? ` | errors=${JSON.stringify(errs)}` : '')};
}

const S = {
  // Someone else posts the file while the form is open: told once, and nothing more is asked.
  async sn1_tells_when_sniped(browser, v) {
    const r = await open(browser, v, FROM_X);
    const first = await r.page.evaluate(() => window.__urls.slice());
    const before = await notice(r.page);
    await r.page.evaluate(() => {
      window.__post = 9001;
    });
    await sleep(2500);
    const n = await notice(r.page);
    const asked = await r.page.evaluate(() => window.__urls.length);
    await sleep(2500);
    // Nor when the tab is left and come back to.
    await r.page.evaluate(() => {
      window.setHidden(true);
      window.setHidden(false);
    });
    await sleep(500);
    const later = await r.page.evaluate(() => window.__urls.length);
    const count = await r.page.evaluate(() => document.querySelectorAll('.xdsu-sniped').length);
    return fin(r, first.length === 1 && first[0] === `${DANBOORU}/media_assets/777.json?only=id,post[id]`
        && before === null && !!n && n.text === 'Sniped just now: post #9001' && n.href === `${DANBOORU}/posts/9001`
        && later === asked && count === 1,
    `before=${JSON.stringify(before)} notice=${JSON.stringify(n)} asked=${asked} later=${later} count=${count}`);
  },
  // The notice stays until its link is tapped, which opens the post in a new tab.
  async sn2_stays_until_tapped(browser, v) {
    const r = await open(browser, v, FROM_X);
    await r.page.evaluate(() => {
      window.__post = 9002;
    });
    await sleep(2500);
    await sleep(9000);
    const still = await notice(r.page);
    await r.page.locator('.xdsu-sniped a').tap();
    const after = await notice(r.page);
    const opened = await r.page.evaluate(() => window.__opened);
    const url = r.page.url();
    return fin(r, !!still && after === null && opened.length === 1 && opened[0] === `${DANBOORU}/posts/9002`
        && url === `${DANBOORU}/uploads/4321`,
    `still=${JSON.stringify(still)} after=${JSON.stringify(after)} opened=${JSON.stringify(opened)} url=${url}`);
  },
  // A page script's click on the link, with its own address written on it, opens nothing and
  // leaves the notice; nor does one on the cross close it. The user's tap opens the post.
  async sn14_forged_click(browser, v) {
    const r = await open(browser, v, FROM_X);
    await r.page.evaluate(() => {
      window.__post = 9014;
    });
    await sleep(2500);
    const forged = await r.page.evaluate(() => {
      const a = document.querySelector('.xdsu-sniped a');
      if (!a) {
        return null;
      }
      a.href = 'https://elsewhere.example/c';
      a.click();
      document.querySelector('.xdsu-sniped button').click();
      return {opened: window.__opened.slice(), left: document.querySelectorAll('.xdsu-sniped').length};
    });
    await sleep(300);
    const pages = r.page.context().pages().length;
    const url = r.page.url();
    await r.page.locator('.xdsu-sniped a').tap();
    const after = await notice(r.page);
    const opened = await r.page.evaluate(() => window.__opened);
    return fin(r, !!forged && forged.opened.length === 0 && forged.left === 1 && pages === 1
        && url === `${DANBOORU}/uploads/4321` && after === null
        && opened.length === 1 && opened[0] === `${DANBOORU}/posts/9014`,
    `forged=${JSON.stringify(forged)} pages=${pages} url=${url} after=${JSON.stringify(after)} opened=${JSON.stringify(opened)}`);
  },
  // Its cross sends it away without opening anything.
  async sn3_cross_closes(browser, v) {
    const r = await open(browser, v, FROM_X);
    await r.page.evaluate(() => {
      window.__post = 9003;
    });
    await sleep(2500);
    await r.page.locator('.xdsu-sniped button').tap();
    const after = await notice(r.page);
    const opened = await r.page.evaluate(() => window.__opened);
    return fin(r, after === null && opened.length === 0, `after=${JSON.stringify(after)} opened=${JSON.stringify(opened)}`);
  },
  // A file that was a post when the form opened: Danbooru's own page says so. One request.
  async sn4_already_posted(browser, v) {
    const r = await open(browser, v, FROM_X, {post: 9004});
    await sleep(2500);
    const n = await notice(r.page);
    const asked = await r.page.evaluate(() => window.__urls.length);
    return fin(r, n === null && asked === 1, `notice=${JSON.stringify(n)} asked=${asked}`);
  },
  // The post that appears after the form was submitted is the user's own.
  async sn5_own_post(browser, v) {
    const r = await open(browser, v, FROM_X);
    await r.page.evaluate(() => {
      // The page stays, to see what the script does next.
      document.addEventListener('submit', (ev) => ev.preventDefault());
      document.querySelector('.upload-form').requestSubmit();
      window.__post = 9005;
    });
    await sleep(2500);
    const n = await notice(r.page);
    const asked = await r.page.evaluate(() => window.__urls.length);
    return fin(r, n === null && asked === 1, `notice=${JSON.stringify(n)} asked=${asked}`);
  },
  // Nothing is asked from a hidden tab; shown again, it goes on at once.
  async sn6_hidden_tab(browser, v) {
    const r = await open(browser, v, FROM_X);
    await r.page.evaluate(() => {
      window.setHidden(true);
      window.__post = 9006;
    });
    await sleep(4500);
    const hiddenAsked = await r.page.evaluate(() => window.__urls.length);
    const hiddenNotice = await notice(r.page);
    await r.page.evaluate(() => window.setHidden(false));
    await sleep(500);
    const n = await notice(r.page);
    return fin(r, hiddenAsked === 1 && hiddenNotice === null && !!n && n.text === 'Sniped just now: post #9006',
        `hiddenAsked=${hiddenAsked} hiddenNotice=${JSON.stringify(hiddenNotice)} notice=${JSON.stringify(n)}`);
  },
  // Upload To Danbooru tells the same on this page: its notice is hidden.
  async sn7_hides_mod_notice(browser, v) {
    const r = await open(browser, v, FROM_X);
    const display = await r.page.evaluate(() => {
      const theirs = document.createElement('div');
      theirs.className = 'ex-utb-posted-toast';
      theirs.textContent = 'Sniped just now: post #1';
      document.body.appendChild(theirs);
      return getComputedStyle(theirs).display;
    });
    return fin(r, display === 'none', `display=${display}`);
  },
  // A file from elsewhere is another script's: nothing asked, nothing added to the page.
  async sn8_not_from_x(browser, v) {
    const out = [];
    for (const source of ['https://i.pximg.net/img-original/img/2024/05/06/07/08/09/123_p0.png', '']) {
      const r = await open(browser, v, source, {post: null});
      await r.page.evaluate(() => {
        window.__post = 9008;
      });
      await sleep(2500);
      const s = await r.page.evaluate(() => ({asked: window.__urls.length, styles: document.querySelectorAll('head > style').length,
        own: document.querySelectorAll('[class^="xdsu-"]').length}));
      const f = await fin(r, s.asked === 0 && s.styles === 0 && s.own === 0, `${source || '(no source)'}: ${JSON.stringify(s)}`);
      out.push(f);
    }
    return {pass: out.every((f) => f.pass), detail: out.map((f) => f.detail).join(' || ')};
  },
  // No form (an upload still being fetched, or one of several files): nothing.
  async sn9_no_form(browser, v) {
    const r = await open(browser, v, FROM_X, {body: '<div id="c-uploads"><p>Processing upload...</p></div>'});
    await sleep(2500);
    const asked = await r.page.evaluate(() => window.__urls.length);
    return fin(r, asked === 0, `asked=${asked}`);
  },
  // On a desktop as on a phone: the script serves both.
  async sn10_desktop(browser, v) {
    const r = await open(browser, v, FROM_X, {ctxOpts: DESKTOP});
    await r.page.evaluate(() => {
      window.__post = 9010;
    });
    await sleep(2500);
    const n = await notice(r.page);
    await r.page.locator('.xdsu-sniped a').click();
    const opened = await r.page.evaluate(() => window.__opened);
    return fin(r, !!n && n.text === 'Sniped just now: post #9010' && opened.length === 1,
        `notice=${JSON.stringify(n)} opened=${JSON.stringify(opened)}`);
  },
  // Nothing of what the script does on X happens here: no menu, no account check, no lookups.
  async sn11_nothing_of_x(browser, v) {
    const r = await open(browser, v, FROM_X);
    await sleep(2500);
    const s = await r.page.evaluate(() => ({menus: window.__menus, profile: window.__profileReqs.length,
      urls: [...new Set(window.__urls)], toast: document.querySelectorAll('.xdsu-toast, .xdsu-bar, .xdsu-upload-btn').length}));
    return fin(r, s.menus.length === 0 && s.profile === 0 && s.toast === 0
        && s.urls.length === 1 && s.urls[0].includes('/media_assets/777.json'), JSON.stringify(s));
  },
  // A pixel-perfect duplicate: the Post button is off and the reason shown, no way of sending the
  // form is left, and there is nothing to watch.
  async sn15_identical_is_blocked(browser, v) {
    const r = await open(browser, v, FROM_X, {body: uploadPage(FROM_X, undefined, IDENTICAL)});
    await r.page.evaluate(() => {
      window.__submits = 0;
      document.addEventListener('submit', (ev) => {
        ev.preventDefault();
        window.__submits++;
      });
    });
    await r.page.locator('#post_source').press('Enter');
    const s = await r.page.evaluate(() => {
      const button = document.querySelector('.upload-form [type="submit"]');
      // As Danbooru's Ctrl+Enter does.
      button.click();
      const el = document.querySelector('.xdsu-blocked');
      return {off: button.disabled, submits: window.__submits, asked: window.__urls.length, text: el && el.textContent};
    });
    return fin(r, s.off && s.submits === 0 && s.asked === 0
        && s.text === 'An identical post already exists.\nUpload is blocked.', JSON.stringify(s));
  },
  // Blocked without the badge too, which Danbooru leaves out where the image may not be seen: the
  // line under the button is there still.
  async sn16_blocked_without_badge(browser, v) {
    const line = '<div class="upload-warning-details"><div class="upload-pixel-perfect-duplicate-warning">'
      + 'Exact duplicate of <a href="/posts/5">post #5</a></div></div></form>';
    const body = uploadPage(FROM_X).replace(/<div class="upload-image-container">.*?<\/div><\/div>/, '')
        .replace('</form>', line);
    const r = await open(browser, v, FROM_X, {body});
    const s = await r.page.evaluate(() => ({off: document.querySelector('.upload-form [type="submit"]').disabled,
      badges: document.querySelectorAll('.upload-warning-badges').length}));
    return fin(r, s.off && s.badges === 0, JSON.stringify(s));
  },
  // A file that is no pixel-perfect duplicate, or one from elsewhere, keeps its button.
  async sn17_others_not_blocked(browser, v) {
    const out = [];
    const pixiv = 'https://i.pximg.net/img-original/img/2024/05/06/07/08/09/123_p0.png';
    for (const [source, warning] of [[FROM_X, SIMILAR], [pixiv, IDENTICAL]]) {
      const r = await open(browser, v, source, {body: uploadPage(source, undefined, warning)});
      const s = await r.page.evaluate(() => ({off: document.querySelector('.upload-form [type="submit"]').disabled,
        shown: document.querySelectorAll('.xdsu-blocked').length}));
      out.push(await fin(r, !s.off && s.shown === 0, `${source}: ${JSON.stringify(s)}`));
    }
    return {pass: out.every((f) => f.pass), detail: out.map((f) => f.detail).join(' || ')};
  },
  // Only a number goes into the address asked for.
  async sn12_asset_not_a_number(browser, v) {
    const r = await open(browser, v, FROM_X, {body: uploadPage(FROM_X, '../profile')});
    await sleep(2500);
    const asked = await r.page.evaluate(() => window.__urls.length);
    return fin(r, asked === 0, `asked=${asked}`);
  },
  // A tweet's media file as the source counts as from X too.
  async sn13_media_source(browser, v) {
    const r = await open(browser, v, 'https://pbs.twimg.com/media/AbCdEf.jpg:orig');
    const asked = await r.page.evaluate(() => window.__urls.length);
    return fin(r, asked === 1, `asked=${asked}`);
  },
};

(async () => {
  const browser = await chromium.launch();
  for (const v of variants) {
    console.log(`\n===== ${v} =====`);
    for (const [name, fn] of Object.entries(S)) {
      if (only && !only.includes(name)) {
        continue;
      }
      try {
        const r = await withTimeout(fn(browser, v), 40000);
        console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${name}\n      ${r.detail}`);
      } catch (e) {
        console.log(`HARNESS-ERROR ${name}: ${e.message.split('\n')[0]}`);
      }
    }
  }
  await browser.close();
})();
