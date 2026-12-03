import {defineConfig} from 'vite';
import monkey from 'vite-plugin-monkey';
import {APP_VERSION} from './src/version.ts';

const RAW_URL = 'https://github.com/AkaringoP/JavaScripts/raw/refs/heads';

/**
 * Where each published build lives, at the branch's root: production on
 * the monorepo's build branch next to the other projects' bundles (existing
 * installs move here through the old path's transition release, T2T), the
 * development variant on testbuild, which every push to a working branch
 * replaces (.github/workflows/pfp-testbuild.yml).
 */
const PUBLISH_URL = {
  production: `${RAW_URL}/build/PersonalFavoritePages.user.js`,
  development: `${RAW_URL}/testbuild/PersonalFavoritePages.user.js`,
};

/**
 * The development variant's version: APP_VERSION plus the build's UTC time
 * as a fourth part (2.0.0.202612021230), so Tampermonkey takes each new
 * testbuild as an update.
 */
function devVersion(): string {
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
  return `${APP_VERSION}.${stamp}`;
}

// Three builds:
//   production  (vite build)                     → dist/, published on build
//   development (vite build --mode development) → dist/dev/, published on
//               testbuild: a variant with its own name and namespace that
//               installs beside the real one (turn one of them off: both
//               would draw their UI; they share the saved pages)
//   test        (vite build --mode test)        → test/.out/, the bundle the
//               tests run, with the hook from src/debug.ts
// @name, @namespace, @match and @run-at match the v1.x header to the letter:
// Tampermonkey tells scripts apart by name and namespace. @grant and
// @connect changed in v2.4 (feature E).
export default defineConfig(({mode}) => {
  const isDev = mode === 'development';
  return {
    build: {
      outDir: mode === 'test' ? 'test/.out' : isDev ? 'dist/dev' : 'dist',
      // styles.css goes in as written: minifying it reorders declarations,
      // and the bundle stays readable like the rest of the script.
      cssMinify: false,
    },
    plugins: [
      monkey({
        entry: 'src/main.ts',
        build: {fileName: 'PersonalFavoritePages.user.js'},
        userscript: {
          name: isDev
            ? 'Danbooru Personal Favorite Pages (dev)'
            : 'Danbooru Personal Favorite Pages',
          namespace: isDev
            ? 'https://github.com/AkaringoP/personal-favorite-pages-dev'
            : 'https://github.com/AkaringoP',
          version: isDev ? devVersion() : APP_VERSION,
          description:
            'Save frequently used Danbooru pages per account, with memos, ' +
            'a custom order and quick navigation.',
          author: 'AkaringoP',
          license: 'MIT',
          match: ['*://danbooru.donmai.us/*'],
          icon: 'https://danbooru.donmai.us/favicon.ico',
          updateURL: isDev ? PUBLISH_URL.development : PUBLISH_URL.production,
          downloadURL: isDev ? PUBLISH_URL.development : PUBLISH_URL.production,
          'run-at': 'document-start',
          // Feature E (E.1, user decision 2026-12-03): sync through the
          // user's own Gists. Danbooru's CSP allows only same-origin
          // requests, so GitHub is reached through the manager. Sign-in is
          // GitHub's device flow (github.com), the Gists are on
          // api.github.com, and a file above 900 KiB is read from its
          // raw_url (gist.githubusercontent.com). The token lives in the
          // manager's storage.
          grant: [
            'GM_xmlhttpRequest',
            'GM_getValue',
            'GM_setValue',
            'GM_deleteValue',
          ],
          connect: [
            'github.com',
            'api.github.com',
            'gist.githubusercontent.com',
          ],
        },
      }),
    ],
  };
});
