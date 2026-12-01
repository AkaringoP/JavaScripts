import {copyFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {defineConfig} from 'vite';
import type {Plugin} from 'vite';
import monkey from 'vite-plugin-monkey';

import pkg from './package.json' with {type: 'json'};

const BUNDLE = 'PixivSearchAndUpload.user.js';

/**
 * Copies the bundle from dist/ to the project folder, where it is committed
 * so that the branch's raw address installs it.
 */
function publishBundle(): Plugin {
  return {
    name: 'pdsu-publish-bundle',
    apply: 'build',
    closeBundle(): void {
      copyFileSync(
        fileURLToPath(new URL(`./dist/${BUNDLE}`, import.meta.url)),
        fileURLToPath(new URL(`./${BUNDLE}`, import.meta.url)),
      );
    },
  };
}

// The userscript's header. @grant lines are collected from the GM_* imports
// in src/, and @version is package.json's. @updateURL and @downloadURL go
// in with 1.0.0, pointing at the bundle on main. Until then a userscript
// manager updates from the address the script was installed from.
export default defineConfig({
  define: {
    PDSU_VERSION: JSON.stringify(pkg.version),
  },
  build: {
    minify: false,
    target: 'es2022',
  },
  plugins: [
    monkey({
      entry: 'src/main.ts',
      userscript: {
        name: 'Pixiv Danbooru Search and Upload',
        namespace: 'https://github.com/AkaringoP',
        version: pkg.version,
        description:
          'Show Danbooru-presence bars on pixiv thumbnails and artworks and add a one-click Danbooru upload button. For the mobile pages (Tampermonkey).',
        author: 'AkaringoP',
        license: 'MIT',
        // Danbooru's upload pages: there the script tells when someone
        // else posts the file first (confirmed by the owner, 2026-12-01).
        match: ['*://www.pixiv.net/*', '*://*.donmai.us/uploads/*'],
        icon: 'https://danbooru.donmai.us/favicon.ico',
        connect: ['danbooru.donmai.us', 'donmai.us'],
        noframes: true,
      },
      build: {
        fileName: BUNDLE,
      },
    }),
    publishBundle(),
  ],
});
