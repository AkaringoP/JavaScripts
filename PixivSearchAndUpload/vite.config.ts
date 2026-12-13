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
// in src/, and @version is package.json's. @updateURL and @downloadURL
// point at the bundle on main, which is the release (since 1.0.0).
/** The released bundle: the file on main. */
const RELEASE_URL =
  'https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/PixivSearchAndUpload/PixivSearchAndUpload.user.js';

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
        // Reworded for the desktop pages (confirmed by the owner,
        // 2026-12-11).
        description:
          'Show whether pixiv artworks are on Danbooru, on thumbnails and artwork pages, and add a one-click Danbooru upload button. For the mobile and desktop pages (Tampermonkey).',
        author: 'AkaringoP',
        license: 'MIT',
        // Danbooru's upload pages: there the script tells when someone
        // else posts the file first (confirmed by the owner, 2026-12-01).
        match: ['*://www.pixiv.net/*', '*://*.donmai.us/uploads/*'],
        icon: 'https://danbooru.donmai.us/favicon.ico',
        connect: ['danbooru.donmai.us', 'donmai.us'],
        noframes: true,
        updateURL: RELEASE_URL,
        downloadURL: RELEASE_URL,
      },
      build: {
        fileName: BUNDLE,
      },
    }),
    publishBundle(),
  ],
});
