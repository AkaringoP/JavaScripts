import {defineConfig} from 'vite';
import monkey from 'vite-plugin-monkey';

import pkg from './package.json' with {type: 'json'};

// What the build workflow puts on the `build` branch.
const RELEASE_URL =
  'https://github.com/AkaringoP/JavaScripts/raw/build/groupingtags.user.js';

export default defineConfig({
  plugins: [
    monkey({
      entry: 'src/main.ts',
      userscript: {
        name: 'Danbooru Grouping Tags',
        namespace: 'http://tampermonkey.net/',
        version: pkg.version,
        description: 'Grouping Tags for Danbooru',
        author: 'AkaringoP',
        // Posts, and the page with the numbers in `src/stats-page.ts`.
        match: [
          'https://danbooru.donmai.us/posts/*',
          'https://danbooru.donmai.us/grouping_tags',
        ],
        grant: [
          'GM_setValue',
          'GM_getValue',
          'GM_deleteValue',
          'GM_registerMenuCommand',
          'GM_xmlhttpRequest',
        ],
        // The groups, and the sign-in of Highlight Important Tags.
        connect: [
          'groupingtags-api.akaringop.workers.dev',
          'hit-api.akaringop.workers.dev',
        ],
        updateURL: RELEASE_URL,
        downloadURL: RELEASE_URL,
        icon: 'https://danbooru.donmai.us/favicon.ico',
      },
    }),
  ],
});
