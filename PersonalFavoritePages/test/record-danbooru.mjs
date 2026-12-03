/**
 * Records Danbooru's answers to feature B's daily checks, for
 * recorded-checks.test.mjs. Not a test: run it by hand after
 * `npm run build:test`, when the checks' requests change:
 *
 *   node test/record-danbooru.mjs
 *
 * It saves the pages below in a fresh database, runs the checks against
 * danbooru.donmai.us with curl (anonymous: no account, no cookies) and
 * writes every request and its answer to fixtures/danbooru-checks.json.
 * The records were picked on 2026-12-03, one per state; their states
 * change on the site over time, the recording does not.
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {danbooruBody, jsonResponse, loadScript, seed, SITE} from
  './harness.mjs';

const OUT = new URL('./fixtures/danbooru-checks.json', import.meta.url);

/** [path, what it was when picked]. */
const PAGES = [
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

function ask(path) {
  const output = execFileSync('curl', ['-gsS', '-m', '30',
    '-A', 'pfp-test-recorder', '-H', 'Accept: application/json',
    '-w', '\n%{http_code}', SITE + path], {encoding: 'utf8'});
  const cut = output.lastIndexOf('\n');
  return {status: Number(output.slice(cut + 1)),
    body: JSON.parse(output.slice(0, cut))};
}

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
await seed(pfp, PAGES.map(([url, title]) => ({url, title})));
await pfp.probe('checkPageStates')({id: 1, name: 'tester'});
if (pfp.warnings.length) throw new Error(pfp.warnings.join('\n'));
fs.mkdirSync(new URL('./fixtures/', import.meta.url), {recursive: true});
fs.writeFileSync(OUT, JSON.stringify({
  recorded: new Date().toISOString(),
  site: SITE,
  account: 'anonymous',
  pages: PAGES,
  responses,
}, null, 1) + '\n');
console.log(`${Object.keys(responses).length} requests recorded in ${OUT}`);
