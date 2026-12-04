/**
 * Architecture rules of src/ (phase 2, T2.7), checked on the sources with
 * the TypeScript parser:
 * - imports go down the layers only, and never in a cycle;
 * - a module's top level touches no page object (only main.ts runs code:
 *   in the bundle every other module's top level runs before it);
 * - no innerHTML, and no @ts-nocheck;
 * - fetch only where the script's two same-origin requests live;
 * - the userscript manager's APIs (GM_*, the '$' module) only in
 *   features/sync/, the one place that leaves Danbooru (feature E).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src');

/**
 * Layers, lowest first: a module may import its own layer or lower ones.
 * Matched by path prefix, the longest first.
 */
const LAYERS = [
  ['config.ts', 0], ['version.ts', 0], ['debug.ts', 0], ['styles.css', 0],
  ['model/', 1],
  ['storage/', 2],
  ['registry.ts', 3],
  ['ui/', 4],
  ['features/', 5],
  ['integrations/', 6],
  ['boot/', 7],
  ['main.ts', 8],
];

/** The only modules that may call fetch (CLAUDE.md: two requests). */
const FETCH_ALLOWED = new Set([
  'boot/document-start.ts',  // a topic's post count, ?page=last
  'features/danbooru-api.ts',  // the daily checks, the tag memo lookups
]);

/** Page objects no module's top level may touch. */
const PAGE_GLOBALS = new Set(['document', 'window', 'location', 'history',
  'navigator', 'indexedDB', 'localStorage', 'sessionStorage']);

/** @return {!Array<string>} Every .ts file under src/, relative. */
function sources(dir = SRC) {
  return readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.ts') ? [relative(SRC, path)] : [];
  }).sort();
}

const files = sources();
const parsed = new Map(files.map((file) => [file, ts.createSourceFile(
    file, readFileSync(join(SRC, file), 'utf8'), ts.ScriptTarget.Latest,
    true)]));

/**
 * @param {string} file Relative to src/.
 * @return {number}
 */
function layerOf(file) {
  const match = LAYERS.filter(([prefix]) => file === prefix ||
      file.startsWith(prefix)).sort((a, b) => b[0].length - a[0].length)[0];
  assert.ok(match, `${file} is in no layer: add it to LAYERS`);
  return match[1];
}

/**
 * @param {string} file
 * @return {!Array<string>} The src/ files it imports (types included).
 */
function importsOf(file) {
  const out = [];
  for (const node of parsed.get(file).statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) {
      continue;
    }
    const spec = node.moduleSpecifier;
    if (!spec || !ts.isStringLiteral(spec) || !spec.text.startsWith('.')) {
      continue;
    }
    const path = spec.text.replace(/\?.*$/, '');
    const target = relative(SRC, resolve(SRC, dirname(file), path));
    out.push(target.endsWith('.css') ? target : `${target}.ts`);
  }
  return out;
}

test('every import goes to the same layer or a lower one', () => {
  const upward = [];
  for (const file of files) {
    for (const target of importsOf(file)) {
      if (layerOf(target) > layerOf(file)) upward.push(`${file} → ${target}`);
    }
  }
  assert.deepEqual(upward, []);
});

test('no import cycles', () => {
  const state = new Map();
  const cycles = [];
  const visit = (file, path) => {
    if (state.get(file) === 'done') return;
    if (state.get(file) === 'open') {
      cycles.push([...path.slice(path.indexOf(file)), file].join(' → '));
      return;
    }
    state.set(file, 'open');
    for (const target of importsOf(file)) {
      if (parsed.has(target)) visit(target, [...path, file]);
    }
    state.set(file, 'done');
  };
  for (const file of files) visit(file, []);
  assert.deepEqual(cycles, []);
});

test('only main.ts runs code that touches the page at its top level', () => {
  const touches = [];
  const isFunction = (node) => ts.isFunctionLike(node) ||
      ts.isClassDeclaration(node);
  for (const file of files.filter((name) => name !== 'main.ts')) {
    const source = parsed.get(file);
    const walk = (node) => {
      if (isFunction(node)) return;
      if (ts.isIdentifier(node) && PAGE_GLOBALS.has(node.text) &&
          !(ts.isPropertyAccessExpression(node.parent) &&
            node.parent.name === node) &&
          !ts.isPropertyAssignment(node.parent) &&
          // A member of a type (`history?: unknown`) is no code.
          !ts.isPropertySignature(node.parent) &&
          !ts.isTypeReferenceNode(node.parent)) {
        const {line} = source.getLineAndCharacterOfPosition(node.getStart());
        touches.push(`${file}:${line + 1} ${node.text}`);
      }
      ts.forEachChild(node, walk);
    };
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement)) walk(statement);
    }
  }
  assert.deepEqual(touches, []);
});

/**
 * @param {!ts.SourceFile} source
 * @return {!Array<{text: string, line: number}>} Its identifiers and
 *     property names, comments left out.
 */
function identifiers(source) {
  const out = [];
  const walk = (node) => {
    if (ts.isIdentifier(node)) {
      out.push({text: node.text,
        line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1});
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return out;
}

test('no innerHTML, no @ts-nocheck', () => {
  const found = [];
  for (const file of files) {
    for (const {text, line} of identifiers(parsed.get(file))) {
      if (text === 'innerHTML') found.push(`${file}:${line}`);
    }
    if (/@ts-nocheck/.test(readFileSync(join(SRC, file), 'utf8'))) {
      found.push(`${file}: @ts-nocheck`);
    }
  }
  assert.deepEqual(found, []);
});

/** Each brand, and the one module whose gate may make it. */
const BRAND_MAKERS = new Map([
  ['SanitizedUrl', 'model/url.ts'],  // sanitizeUrl
  ['UserId', 'model/user.ts'],  // getCurrentUser
]);

test('a brand is cast to only by its gate', () => {
  const found = [];
  for (const file of files) {
    const source = parsed.get(file);
    const walk = (node) => {
      if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
          ts.isTypeReferenceNode(node.type) &&
          ts.isIdentifier(node.type.typeName)) {
        const maker = BRAND_MAKERS.get(node.type.typeName.text);
        if (maker && maker !== file) {
          const {line} = source.getLineAndCharacterOfPosition(node.getStart());
          found.push(`${file}:${line + 1} as ${node.type.typeName.text}`);
        }
      }
      ts.forEachChild(node, walk);
    };
    walk(source);
  }
  assert.deepEqual(found, []);
});

test('fetch only in the modules that make the two requests', () => {
  const found = new Set();
  for (const file of files) {
    if (identifiers(parsed.get(file)).some(({text}) => text === 'fetch')) {
      found.add(file);
    }
  }
  assert.deepEqual([...found].filter((file) => !FETCH_ALLOWED.has(file)),
      []);
  assert.deepEqual([...FETCH_ALLOWED].filter((file) => !found.has(file)), [],
      'an allowed module that no longer fetches comes off the list');
});

/** Where the manager's APIs may be used (feature E, E.1). */
const GM_ALLOWED = 'features/sync/';

/**
 * @param {!ts.SourceFile} source
 * @return {!Array<string>} What in it is the manager's: imports from '$'
 *     and GM_* / GM / unsafeWindow names.
 */
function managerUses(source) {
  const found = [];
  for (const node of source.statements) {
    if (ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        node.moduleSpecifier.text === '$') {
      found.push("import from '$'");
    }
  }
  for (const {text} of identifiers(source)) {
    if (/^GM_|^GM$|^unsafeWindow$/.test(text)) found.push(text);
  }
  return found;
}

test('the manager\'s APIs only in features/sync/', () => {
  const sample = ts.createSourceFile('sample.ts',
      "import {GM_getValue} from '$';\nGM_xmlhttpRequest({});\n" +
      'unsafeWindow.x = GM.info;\n', ts.ScriptTarget.Latest, true);
  assert.deepEqual([...new Set(managerUses(sample))].sort(),
      ["import from '$'", 'GM', 'GM_getValue', 'GM_xmlhttpRequest',
        'unsafeWindow'].sort(), 'the check finds each kind');
  const outside = files.filter((file) => !file.startsWith(GM_ALLOWED))
      .flatMap((file) => managerUses(parsed.get(file))
          .map((use) => `${file}: ${use}`));
  assert.deepEqual(outside, []);
});
