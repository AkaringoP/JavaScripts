// Checks the writing rules that can be counted.
//   node scripts/check-writing.mjs          fails on anything over the budget
//   node scripts/check-writing.mjs --init   writes the counts of now as the budget
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';

/** This project's interface has no emoji. */
const ALLOWED_EMOJI = '';
/** Generated files, others' work and records kept as they were written. */
const NOT_CHECKED = [/(^|\/)(dist|archives|node_modules)\//, /\.min\.js$/];
/** The letters before the numbers of task lists (not `R`: R-18). */
const TASK_PREFIXES = 'T|G|D';

const BUDGET = 'writing-budget.json';
const REMEDY = {
  emDash: 'use a comma, a colon, brackets or a full stop',
  taskNumber: 'say the reason instead of the number',
  release: 'say how it is now; the CHANGELOG holds when it changed',
  emoji: 'write the word; only controls and states carry an emoji',
  emptyCatch: 'say why the error may be ignored',
  brokenLink: 'point the link at a file that exists',
};

const count = (text, re) => [...text.matchAll(re)].length;

/** The lines of a source, told apart: comments, and code without them. */
function split(text) {
  const comments = [];
  const code = [];
  for (const line of text.split('\n')) {
    const [, before, after = ''] = /^(.*?)(?:(?:^|\s)\/\/\s(.*))?$/.exec(line);
    if (/^\s*(\/\/|\/?\*)/.test(line)) comments.push(line);
    else {
      code.push(before);
      comments.push(after);
    }
  }
  return {comments: comments.join('\n'), code: code.join('\n')};
}

function brokenLinks(file, text) {
  const links = text
    .replace(/`{3}[^]*?`{3}/g, '')
    .matchAll(/\]\((?!\w+:|#|\/)([^)#\s]+)/g);
  return [...links].filter(
    ([, to]) => !existsSync(path.join(path.dirname(file), decodeURI(to))),
  ).length;
}

function countsOf(file) {
  const text = readFileSync(file, 'utf8');
  const emDash = count(
    text.replace(/(['"`>|]\s*)\u2014(?=\s*['"`<|])/g, ''),
    /\u2014/g,
  );
  if (file.endsWith('.md'))
    return {emDash, brokenLink: brokenLinks(file, text)};
  const {comments, code} = split(text);
  const inTest = /(^|\/)tests?\//.test(file);
  const task = new RegExp(
    `(?<![\\w-])(?:${TASK_PREFIXES})-\\d+\\b(?!\\s*-?\\d)`,
    'g',
  );
  const emoji = [
    ...code.matchAll(
      /\p{Emoji_Presentation}|\p{Extended_Pictographic}\ufe0f|[\u2605\u2713]/gu,
    ),
  ].filter(([e]) => !ALLOWED_EMOJI.includes(e.replace('\ufe0f', '')));
  return {
    emDash,
    taskNumber: count(comments, task),
    release: inTest ? 0 : count(comments, /\bv\d+\.\d+(?:\.\d+)?\b/g),
    emoji: inTest ? 0 : emoji.length,
    emptyCatch: count(text, /catch\s*(?:\([^)]*\)\s*)?\{\s*\}/g),
  };
}

const files = execFileSync(
  'git',
  ['ls-files', '-z', '*.md', '*.js', '*.mjs', '*.ts'],
  {encoding: 'utf8'},
)
  .split('\0')
  .filter(f => f && existsSync(f) && !NOT_CHECKED.some(re => re.test(f)));

const now = {};
for (const file of files) {
  for (const [kind, n] of Object.entries(countsOf(file))) {
    if (n > 0) (now[kind] ??= {})[file] = n;
  }
}

if (process.argv.includes('--init')) {
  writeFileSync(BUDGET, JSON.stringify(now, null, 2) + '\n');
  for (const [kind, by] of Object.entries(now)) {
    const total = Object.values(by).reduce((a, b) => a + b, 0);
    console.log(`${kind}: ${total} in ${Object.keys(by).length} files`);
  }
  process.exit();
}

const budget = existsSync(BUDGET)
  ? JSON.parse(readFileSync(BUDGET, 'utf8'))
  : {};
const wrong = [];
for (const [kind, remedy] of Object.entries(REMEDY)) {
  const names = new Set([
    ...Object.keys(now[kind] ?? {}),
    ...Object.keys(budget[kind] ?? {}),
  ]);
  for (const file of names) {
    const n = now[kind]?.[file] ?? 0;
    const most = budget[kind]?.[file] ?? 0;
    if (n > most)
      wrong.push(`${file}: ${kind} ${n}, at most ${most}: ${remedy}`);
    if (n < most)
      wrong.push(
        `${file}: ${kind} is down to ${n}: lower ${most} in ${BUDGET}`,
      );
  }
}
if (wrong.length) {
  console.error(wrong.join('\n'));
  process.exit(1);
}
console.log(`Writing rules: ${files.length} files, nothing over.`);
