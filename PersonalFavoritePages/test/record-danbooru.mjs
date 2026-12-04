/**
 * Records Danbooru's answers for recorded-checks.test.mjs (feature B's
 * daily checks) and recorded-watches.test.mjs (feature C's watches). Not a
 * test: run it by hand after `npm run build:test`, when those requests
 * change:
 *
 *   node test/record-danbooru.mjs            # both
 *   node test/record-danbooru.mjs checks     # fixtures/danbooru-checks.json
 *   node test/record-danbooru.mjs watches    # fixtures/danbooru-watches.json
 *
 * It saves the pages below in a fresh database, runs the script against
 * danbooru.donmai.us with curl (anonymous: no account, no cookies) and
 * writes every request and its answer. The check records were picked on
 * 2026-12-03, one per state; their states change on the site over time,
 * the recording does not.
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {danbooruBody, jsonResponse, loadScript, plain, seed, SITE} from
  './harness.mjs';

const ME = {id: 1, name: 'tester'};

/** [path, what it was when picked]. */
const CHECK_PAGES = [
  ['/posts/12679738', 'deleted post'],
  ['/posts/12681793', 'banned post'],
  ['/posts/12681980', 'active post'],
  ['/posts/2000000000', 'no such post'],
  ['/pools/32898', 'deleted pool'],
  ['/pools/21194', 'active pool'],
  ['/forum_topics/38846', 'deleted topic'],
  ['/forum_topics/38297', 'locked topic'],
  ['/forum_topics/38976?page=last', 'topic with a pending BUR'],
  ['/forum_posts/487684', 'post with a pending BUR'],
  ['/forum_posts/487678', 'post with an approved BUR'],
  ['/forum_posts/487598', 'post with a rejected BUR'],
  ['/forum_posts/474245', 'post with a failed BUR'],
  ['/forum_posts/469941', 'post with a BUR being applied'],
  ['/comments/2650367', 'deleted comment'],
  ['/comments/2650403', 'comment'],
  ['/artists/425888', 'artist merged into gumugusi'],
  ['/bulk_update_requests/70578', 'rejected BUR'],
  ['/bulk_update_requests/68475', 'failed BUR'],
  ['/wiki_pages/looking_away', 'deprecated tag'],
  ['/wiki_pages/various_foods', 'tag on no posts'],
  ['/wiki_pages/sketch_pad', 'general tag aliased to sketchbook'],
  ['/wiki_pages/ninbusu', 'artist tag aliased to gumugusi'],
  ['/wiki_pages/help:api', 'not a tag'],
  ['/posts?tags=touhou', 'a search: not checked'],
];

/** [path, what it is]: pages to watch, and two that cannot be. */
const WATCH_PAGES = [
  ['/posts?tags=touhou', 'post search'],
  // Its newest posts were one deleted and one banned when it was first
  // recorded (2026-12-04): the JSON lists them, the gallery does not
  // (final review R27).
  ['/posts?tags=id:12686420..12686442', 'post search with hidden posts'],
  ['/posts?tags=touhou+order:score', 'post search by score'],
  ['/wiki_pages/hatsune_miku', 'tag wiki'],
  ['/artists/242747', 'artist (gumugusi)'],
  ['/notes', 'notes'],
  ['/comments?group_by=comment', 'comments'],
  ['/forum_posts', 'forum posts'],
  ['/tag_aliases', 'tag aliases'],
  ['/pools/5', 'pool'],
];

/** WATCH_START_SAMPLE: how many items turning a watch on asks for. */
const START_SAMPLE = 20;

/**
 * Each watched page is then set back to have seen only up to this item
 * of its starting sample, so the check finds new items and "new only"
 * has some to list.
 */
const SEEN_BACK = 4;

/** @param {string} href A path (the daily checks) or a whole address. */
function ask(href) {
  const output = execFileSync('curl', ['-gsS', '-m', '30',
    '-A', 'pfp-test-recorder', '-H', 'Accept: application/json',
    '-w', '\n%{http_code}', href.startsWith('/') ? SITE + href : href],
  {encoding: 'utf8'});
  const cut = output.lastIndexOf('\n');
  return {status: Number(output.slice(cut + 1)),
    body: JSON.parse(output.slice(0, cut))};
}

/** A blank page whose requests go to Danbooru and are kept. */
function recorder() {
  const responses = {};
  const pfp = loadScript({
    url: `${SITE}/static/blank`,
    body: danbooruBody('<p>blank</p>'),
    fetch: async (href) => {
      const answer = ask(href);
      responses[href] = answer;
      return jsonResponse(answer.body, answer.status);
    },
  });
  return {pfp, responses};
}

function write(name, data) {
  const out = new URL(`./fixtures/${name}`, import.meta.url);
  fs.mkdirSync(new URL('./fixtures/', import.meta.url), {recursive: true});
  fs.writeFileSync(out, JSON.stringify({
    recorded: new Date().toISOString(),
    site: SITE,
    account: 'anonymous',
    ...data,
  }, null, 1) + '\n');
  console.log(`${Object.keys(data.responses).length} requests recorded ` +
      `in ${out}`);
}

async function recordChecks() {
  const {pfp, responses} = recorder();
  await seed(pfp, CHECK_PAGES.map(([url, title]) => ({url, title})));
  await pfp.probe('checkPageStates')(ME);
  if (pfp.warnings.length) throw new Error(pfp.warnings.join('\n'));
  pfp.close();
  write('danbooru-checks.json', {pages: CHECK_PAGES, responses});
}

/**
 * Turns each page's watch on, sets it back SEEN_BACK items, runs a check
 * round, then asks for each watched page's "new only" items (the address
 * the NEW label opens, as JSON).
 */
async function recordWatches() {
  const {pfp, responses} = recorder();
  const {probe} = pfp;
  const records = await seed(pfp,
      WATCH_PAGES.map(([url, title]) => ({url, title})));
  const outcomes = {};
  for (const record of records) {
    outcomes[record.title] = await probe('startWatching')(ME, record);
  }
  const seen = {};
  const newOnly = {};
  for (const record of records) {
    if (outcomes[record.title] !== 'watching') continue;
    const search = await watchedSearchOf(pfp, record.url);
    const sample = responses[probe('watchCheckUrl')(search, START_SAMPLE)]
        .body.map((row) => row.id);
    seen[record.title] = sample[SEEN_BACK] ?? 0;
    newOnly[record.title] = probe('watchCheckUrl')(
        probe('newItemsUrl')(search, seen[record.title]), START_SAMPLE);
  }
  await setSeen(pfp, records, seen);
  await probe('checkWatches')(ME, 0);
  for (const href of Object.values(newOnly)) responses[href] = ask(href);
  if (pfp.warnings.length) throw new Error(pfp.warnings.join('\n'));
  pfp.close();
  write('danbooru-watches.json', {
    pages: WATCH_PAGES, outcomes, seen, newOnly, responses: plain(responses),
  });
}

/**
 * The post search or list a watched page is checked through, an artist
 * named from the cache its start filled. Shared with the replay test.
 * @param {!Object} pfp
 * @param {string} url
 * @return {!Promise<string>}
 */
export async function watchedSearchOf(pfp, url) {
  const {probe} = pfp;
  const artist = probe('artistIdOf')(url);
  const {artists} = await probe('readTagCache')(1, Date.now());
  return probe('watchedSearchUrl')(url,
      artist === null ? undefined : artists.get(artist));
}

/**
 * Sets each watched page's last seen item, and its last check far enough
 * back that the next round asks about it. Shared with the replay test.
 * @param {!Object} pfp
 * @param {!Array<!Object>} records
 * @param {!Object<string, number>} seen By title.
 */
export async function setSeen(pfp, records, seen) {
  const {probe} = pfp;
  const due = Date.now() - 11 * 60 * 1000;
  const states = await probe('listPageStates')(1);
  await probe('withStore')('page_state', 'readwrite', (store) =>
    Promise.all(records.filter((record) => record.title in seen)
        .map((record) => probe('requestToPromise')(store.put({
          ...plain(states.get(record.id)), id: record.id, userId: 1,
          watch: {seenId: seen[record.title], checkedAt: due},
        })))));
}

// Only when run, not when the replay test takes setSeen.
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const which = process.argv.slice(2);
  if (!which.length || which.includes('checks')) await recordChecks();
  if (!which.length || which.includes('watches')) await recordWatches();
}
