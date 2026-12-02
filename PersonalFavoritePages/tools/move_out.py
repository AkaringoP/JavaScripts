"""Phase 2 tool (T2.4; delete with T2.8).

Removes top-level declarations from src/main.ts and adds an import.

Usage, from PersonalFavoritePages/:
  python3 tools/move_out.py . <module path like ./model/url>
           <name,name,...> [--drop-typedef NAME ...]

Each named top-level declaration (function, async function, const, let) is
removed together with the JSDoc / line comments right above it. The
names are then imported from the module. Finally every name in the
`import {...} from './config'` list that main.ts no longer uses is
dropped from that list.
"""
import re
import sys

root, module, names_arg = sys.argv[1:4]
extra = sys.argv[4:]
drop_typedefs = [extra[i + 1] for i, a in enumerate(extra)
                 if a == '--drop-typedef']
names = [n for n in names_arg.split(',') if n]
path = root + '/src/main.ts'
lines = open(path, encoding='utf8').read().split('\n')


def decl_start(name):
    pattern = re.compile(
        r'^(?:async function|function|const|let) ' + re.escape(name) +
        r'\b')
    hits = [i for i, line in enumerate(lines) if pattern.match(line)]
    assert len(hits) == 1, (name, hits)
    return hits[0]


def decl_end(start):
    """The last line of a top-level declaration starting at `start`."""
    line = lines[start]
    if line.startswith(('function', 'async function')):
        i = start
        while lines[i] != '}':
            i += 1
        return i
    # const / let: ends at the first line ending with ';' at depth 0.
    depth = 0
    i = start
    while True:
        text = lines[i]
        depth += text.count('(') + text.count('[') + text.count('{')
        depth -= text.count(')') + text.count(']') + text.count('}')
        if depth <= 0 and text.rstrip().endswith(';'):
            return i
        i += 1


def comment_start(start):
    """First line of the comment block right above `start`."""
    i = start
    while i > 0:
        prev = lines[i - 1]
        stripped = prev.strip()
        if stripped.startswith(('/**', '*', '*/', '//')) and \
                not stripped.startswith('// ====') and \
                not stripped.startswith('// ==='):
            i -= 1
        else:
            break
    return i


spans = []
for name in names:
    start = decl_start(name)
    spans.append((comment_start(start), decl_end(start)))
for name in drop_typedefs:
    hits = [i for i, line in enumerate(lines)
            if re.search(r'\}\} ' + re.escape(name) + r'$', line) or
            line.strip() == '* }} ' + name]
    assert len(hits) == 1, (name, hits)
    end = hits[0] + 1  # the closing */
    assert lines[end].strip() == '*/', lines[end]
    start = end
    while not lines[start].strip().startswith('/**'):
        start -= 1
    spans.append((start, end))

keep = [True] * len(lines)
for start, end in spans:
    for i in range(start, end + 1):
        keep[i] = False
    # One blank line goes with the block.
    if end + 1 < len(lines) and lines[end + 1] == '':
        keep[end + 1] = False
lines = [line for line, k in zip(lines, keep) if k]

# The new import goes after the last import statement.
last_import = max(i for i, line in enumerate(lines)
                  if line.startswith(('import ', "} from '")))
block = ['import {'] + ['  ' + n + ',' for n in names] + \
    ["} from '" + module + "';"]
lines[last_import + 1:last_import + 1] = block

# Prune config imports main.ts no longer uses.
text = '\n'.join(lines)
m = re.search(r"import \{\n((?:  \w+,\n)+)\} from './config';\n", text)
if m:
    imported = re.findall(r'  (\w+),', m.group(1))
    body = text[:m.start()] + text[m.end():]
    used = [n for n in imported
            if re.search(r'(?<![\w.$])' + n + r'(?![\w$])', body)]
    dropped = [n for n in imported if n not in used]
    new_block = 'import {\n' + ''.join('  ' + n + ',\n' for n in used) + \
        "} from './config';\n"
    text = text[:m.start()] + new_block + text[m.end():]
    print('config imports dropped:', ' '.join(dropped) or '-')
open(path, 'w', encoding='utf8').write(text)
print('removed', len(spans), 'blocks')
