import {defineConfig} from 'vite';
import monkey from 'vite-plugin-monkey';
import {APP_VERSION} from './src/version';

/**
 * The production bundle's home: the monorepo's build branch, at its root
 * next to the other projects' bundles. Existing installs move here through
 * the old path's transition release (T2T).
 */
const BUILD_URL =
  'https://github.com/AkaringoP/JavaScripts/raw/refs/heads/build/' +
  'PersonalFavoritePages.user.js';

// Three builds:
//   production  (vite build)                     → dist/, published
//   development (vite build --mode development) → dist/dev/, a variant with
//               its own name and namespace that installs beside the real one
//               (turn one of them off: both would draw their UI)
//   test        (vite build --mode test)        → test/.out/, the bundle the
//               tests run, with the hook from src/debug.ts
// @name, @namespace, @match, @run-at and @grant match the v1.x header to the
// letter: Tampermonkey tells scripts apart by name and namespace.
export default defineConfig(({mode}) => {
  const isDev = mode === 'development';
  return {
    build: {
      outDir: mode === 'test' ? 'test/.out' : isDev ? 'dist/dev' : 'dist',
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
          version: APP_VERSION,
          description:
            'Save frequently used Danbooru pages per account, with memos, ' +
            'a custom order and quick navigation.',
          author: 'AkaringoP',
          license: 'MIT',
          match: ['*://danbooru.donmai.us/*'],
          icon: 'https://danbooru.donmai.us/favicon.ico',
          // The dev variant has no publish branch yet (T2.10): installed by
          // hand, it updates from nowhere.
          updateURL: isDev ? undefined : BUILD_URL,
          downloadURL: isDev ? undefined : BUILD_URL,
          'run-at': 'document-start',
          grant: 'none',
        },
      }),
    ],
  };
});
