// Phase 2 tool (T2.4; delete with T2.8): compares declarations moved out of
// src/main.ts with their old text.
// Usage, from PersonalFavoritePages/:
//   git show 8cc522f:PersonalFavoritePages/src/main.ts > /tmp/skeleton.ts
//   node tools/compare_moved.cjs . /tmp/skeleton.ts src/model/*.ts ...
// 8cc522f is the skeleton commit: the v1.1.0 body as it was (T2.1).
// Each module is transpiled to JS (types gone), every top-level function
// and const in it is looked up by name in the old main.ts, and both are
// printed by the TypeScript printer without comments, so only real code
// differences remain.
const fs = require('fs');
const path = require('path');
const [pkg, oldMain, ...modules] = process.argv.slice(2);
const ts = require(require.resolve('typescript', {paths: [path.resolve(pkg)]}));

const printer = ts.createPrinter({removeComments: true});
const {minifySync} = require(require.resolve('rolldown/experimental', {paths: [path.resolve(pkg)]}));
/** Whitespace, parentheses and unused catch bindings normalised away. */
const canon = (code) => minifySync('x.js', code, {compress: false,
  mangle: false}).code.replace(/catch\(\w+\)\{/g, 'catch{');

/** name -> printed text, for top-level functions and consts of a source. */
function declarations(code, fileName) {
  const file = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest,
      true, ts.ScriptKind.JS);
  const out = new Map();
  for (const node of file.statements) {
    let name = null;
    if (ts.isFunctionDeclaration(node) && node.name) name = node.name.text;
    if (ts.isVariableStatement(node)) {
      const decl = node.declarationList.declarations[0];
      if (ts.isIdentifier(decl.name)) name = decl.name.text;
    }
    if (!name) continue;
    // Drop `export` so old and new print alike.
    const text = canon(printer.printNode(ts.EmitHint.Unspecified, node, file)
        .replace(/^export /, ''));
    out.set(name, text);
  }
  return out;
}

const old = declarations(fs.readFileSync(oldMain, 'utf8'), 'old.js');
let same = 0;
const differ = [];
for (const module of modules) {
  const js = ts.transpileModule(fs.readFileSync(module, 'utf8'), {
    compilerOptions: {target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext, removeComments: true},
  }).outputText;
  for (const [name, text] of declarations(js, module + '.js')) {
    if (!old.has(name)) {
      differ.push(`${path.basename(module)} ${name}: not in the old main.ts`);
      continue;
    }
    if (old.get(name) === text) {
      same++;
    } else {
      differ.push(`${path.basename(module)} ${name}:\n--- old\n` +
          old.get(name) + '\n+++ new\n' + text);
    }
  }
}
console.log(`${same} identical`);
for (const entry of differ) console.log('\n' + entry);
