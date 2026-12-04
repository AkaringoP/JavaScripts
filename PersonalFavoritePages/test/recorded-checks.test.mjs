/**
 * Feature B's daily checks against Danbooru's real answers: the requests
 * and responses in fixtures/danbooru-checks.json were recorded from
 * danbooru.donmai.us (anonymous) by record-danbooru.mjs. The other check
 * tests answer from a Danbooru written to the source (317f586); this one
 * shows the real answers have the shapes they read. A request the
 * recording lacks fails the test: record again.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {danbooruBody, jsonResponse, loadScript, plain, seed, storedRecords,
  SITE} from './harness.mjs';

const RECORDING = JSON.parse(fs.readFileSync(
    new URL('./fixtures/danbooru-checks.json', import.meta.url), 'utf8'));

test('the recorded answers give each saved page its state', async () => {
  const asked = new Set();
  const pfp = loadScript({
    url: `${SITE}/static/blank`,
    body: danbooruBody('<p>blank</p>'),
    fetch: async (href) => {
      const answer = RECORDING.responses[href];
      if (!answer) {
        throw new Error(`not recorded: ${href} ` +
          '(run node test/record-danbooru.mjs)');
      }
      asked.add(href);
      return jsonResponse(answer.body, answer.status);
    },
  });
  await seed(pfp, RECORDING.pages.map(([url, title]) => ({url, title})));
  const {notes} = await pfp.probe('checkPageStates')({id: 1, name: 'tester'});
  assert.deepEqual(pfp.warnings, []);
  assert.deepEqual([...asked].sort(),
      Object.keys(RECORDING.responses).sort(), 'every answer was asked for');

  const states = await pfp.probe('listPageStates')(1);
  const describe = pfp.probe('describeStatus');
  const table = Object.fromEntries((await storedRecords(pfp)).map((r) => {
    const {chips, dim, strike} = plain(describe(states.get(r.id)));
    const look = [dim ? 'dim' : '', strike ? 'strike' : '']
        .filter(Boolean).join(' ');
    return [r.title, [r.url.slice(SITE.length),
      chips.map((chip) => chip.text).join(' | '), look]];
  }));
  assert.deepEqual(table, {
    'deleted post': ['/posts/12679738', 'Deleted', 'dim'],
    'banned post': ['/posts/12681793', 'Banned', 'dim'],
    'active post': ['/posts/12681980', '', ''],
    'no such post': ['/posts/2000000000', 'Unavailable', 'dim'],
    'deleted pool': ['/pools/32898', 'Deleted', 'dim'],
    'active pool': ['/pools/21194', '', ''],
    'deleted topic': ['/forum_topics/38846', 'Deleted', 'dim'],
    'locked topic': ['/forum_topics/38297', 'Locked', 'dim'],
    'topic with a pending BUR':
      ['/forum_topics/38976?page=last', '1 PENDING', ''],
    'post with a pending BUR': ['/forum_posts/487684', 'PENDING', ''],
    'post with an approved BUR': ['/forum_posts/487678', 'APPROVED', 'dim'],
    'post with a rejected BUR': ['/forum_posts/487598', 'REJECTED', 'dim'],
    'post with a failed BUR': ['/forum_posts/474245', 'FAILED', ''],
    'post with a BUR being applied':
      ['/forum_posts/469941', 'APPROVED', 'dim'],
    'deleted comment': ['/comments/2650367', 'Deleted', 'dim'],
    'comment': ['/comments/2650403', '', ''],
    // Moved to the artist it was merged into; checked there next time.
    'artist merged into gumugusi': ['/artists/242747', '', ''],
    'rejected BUR': ['/bulk_update_requests/70578', 'REJECTED', 'dim'],
    'failed BUR': ['/bulk_update_requests/68475', 'FAILED', ''],
    'deprecated tag': ['/wiki_pages/looking_away', 'DEPRECATED', 'strike'],
    'tag on no posts': ['/wiki_pages/various_foods', 'EMPTY', 'strike'],
    'general tag aliased to sketchbook':
      ['/wiki_pages/sketch_pad', 'ALIASED → sketchbook', ''],
    // An artist's wiki moves on, and is checked as its new tag at once.
    'artist tag aliased to gumugusi': ['/wiki_pages/gumugusi', '', ''],
    'not a tag': ['/wiki_pages/help:api', '', ''],
    'a search: not checked': ['/posts?tags=touhou', '', ''],
  });
  assert.match(notes.join(' '), new RegExp(
      '^Moved 1 artist wiki page to the tag it was aliased to: ' +
      'ninbusu → gumugusi\\. Moved 1 artist page to the artist it was ' +
      'merged into: ninbusu → gumugusi\\. 14 saved pages need a look: '));
});
