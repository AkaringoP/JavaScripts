/**
 * Feature C's watches against Danbooru's real answers: the requests and
 * responses in fixtures/danbooru-watches.json were recorded from
 * danbooru.donmai.us (anonymous) by record-danbooru.mjs. Each page's
 * watch is turned on (its newest 20 items, which must come newest first),
 * set back a few items, checked (its newest item), and its "new only"
 * address, the one the NEW label opens, asked for as JSON. The other
 * watch tests answer from a Danbooru written to its source; this one
 * shows the real answers have the shapes they read, and that `id:>N` and
 * `search[id_gt]=N` list exactly the items after N. A request the
 * recording lacks fails the test: record again.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {danbooruBody, jsonResponse, loadScript, plain, seed, SITE} from
  './harness.mjs';
import {setSeen, watchedSearchOf} from './record-danbooru.mjs';

const RECORDING = JSON.parse(fs.readFileSync(
    new URL('./fixtures/danbooru-watches.json', import.meta.url), 'utf8'));
const ME = {id: 1, name: 'tester'};

test('the recorded answers start, check and open each watched page',
    async () => {
      const asked = new Set();
      const pfp = loadScript({
        url: `${SITE}/static/blank`,
        body: danbooruBody('<p>blank</p>'),
        fetch: async (href) => {
          const answer = RECORDING.responses[href];
          if (!answer) {
            throw new Error(`not recorded: ${href} ` +
              '(run node test/record-danbooru.mjs watches)');
          }
          asked.add(href);
          return jsonResponse(answer.body, answer.status);
        },
      });
      const {probe} = pfp;
      const records = await seed(pfp,
          RECORDING.pages.map(([url, title]) => ({url, title})));
      const outcomes = {};
      for (const record of records) {
        outcomes[record.title] = await probe('startWatching')(ME, record);
      }
      const started = await probe('listPageStates')(1);
      const startedAt = Object.fromEntries(records
          .filter((record) => started.get(record.id)?.watch)
          .map((record) => [record.title,
            started.get(record.id).watch.seenId]));
      await setSeen(pfp, records, RECORDING.seen);
      await probe('checkWatches')(ME, 0);
      assert.deepEqual(pfp.warnings, []);

      const states = await probe('listPageStates')(1);
      const table = {};
      for (const record of records) {
        const watch = states.get(record.id)?.watch;
        table[record.title] = watch ?
          [outcomes[record.title], startedAt[record.title], watch.seenId,
            watch.topId, probe('hasNewItems')(watch)] :
          [outcomes[record.title]];
        if (!watch) continue;
        // What the NEW label opens, and Danbooru's answer to it.
        const search = await watchedSearchOf(pfp, record.url);
        const page = probe('newItemsUrl')(search, watch.seenId);
        assert.equal(probe('sanitizeUrl')(page).ok, true, page);
        const href = probe('watchCheckUrl')(page, 20);
        assert.equal(href, RECORDING.newOnly[record.title], record.title);
        asked.add(href);
        const fresh = RECORDING.responses[href].body.map((row) => row.id);
        const sample = RECORDING.responses[probe('watchCheckUrl')(search, 20)]
            .body.map((row) => row.id);
        assert.deepEqual(fresh, sample.filter((id) => id > watch.seenId),
            `${record.title}: only the items after the last seen, all`);
        assert.equal(fresh[0], watch.topId, record.title);
      }
      assert.deepEqual(plain(table), {
        // [start, starting point, set back to, newest found, NEW]
        'post search':
          ['watching', 12683344, 12683227, 12683344, true],
        'post search by score': ['unwatchable'],
        'tag wiki': ['watching', 12683272, 12682150, 12683272, true],
        'artist (gumugusi)':
          ['watching', 12296495, 4793165, 12296495, true],
        'notes': ['watching', 4557128, 4557124, 4557128, true],
        'comments': ['watching', 2650446, 2650442, 2650446, true],
        'forum posts': ['watching', 487727, 487723, 487727, true],
        'tag aliases': ['watching', 248680, 248676, 248680, true],
        'pool': ['unwatchable'],
      });
      assert.deepEqual([...asked].sort(),
          Object.keys(RECORDING.responses).sort(),
          'every answer was asked for');
      pfp.close();
    });
