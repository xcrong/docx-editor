// Architectural guard: no NEW runtime (value) import cycles.
//
// Usage: node scripts/check-no-cycles.mjs [--update]
// Exit non-zero when a value-import strongly-connected component appears
// that is not in scripts/no-cycles-allowlist.json.
// Type-only cycles (erased at compile) are ignored.
//
// Background: Round 5 fixed every cheaply-fixable value cycle (icons,
// Toolbar, measure). The remaining SCCs are accepted by design:
// recursive-descent parsers/serializers over recursive OOXML, plus one
// barrel re-export pair in the painter. See ADR-002.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'packages');
const ALLOWLIST_PATH = path.join(path.dirname(new URL(import.meta.url).pathname), 'no-cycles-allowlist.json');

function resolveImport(fromFile, spec) {
  const parts = fromFile.split('/');
  parts.pop();
  for (const seg of spec.split('/')) {
    if (seg === '.') continue;
    else if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}
const toKey = (f) => f.replace(/\.(tsx?|vue)$/, '');

function walkDirs(dirs) {
  const out = [];
  const stack = dirs.map((d) => path.join(ROOT, d));
  while (stack.length > 0) {
    const cur = stack.pop();
    for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        if (e.name === '__tests__' || e.name === 'dist') continue;
        stack.push(full);
      } else if (/\.tsx?$/.test(e.name) && !e.name.includes('.test.') && !e.name.includes('.spec.')) {
        out.push(path.relative(ROOT, full));
      }
    }
  }
  return out;
}

export async function findValueCycles() {
  // (node walker replaces bun glob)
  const allFiles = walkDirs(['core/src', 'react/src', 'vue/src', 'agents/src', 'i18n/src']);
  const exists = new Set(allFiles.map(toKey));
  const graph = new Map();
  for (const f of allFiles) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const deps = new Set();
    const lines = text.split('\n');
    let i = 0;
    while (i < lines.length) {
      if (/^\s*(import|export)\b/.test(lines[i])) {
        let stmt = lines[i];
        let j = i;
        while (!/from\s+['"]/.test(stmt)) {
          j++;
          if (j >= lines.length || j - i > 12) break;
          stmt += '\n' + lines[j];
        }
        const m = stmt.match(/from\s+['"]([^'"]+)['"]/);
        if (m && m[1].startsWith('.') && !/^\s*(import\s+type|export\s+type)/.test(stmt)) {
          const base = resolveImport(f, m[1]).replace(/\.(tsx?|vue)$/, '');
          for (const c of [base + '.ts', base + '.tsx', base + '/index.ts', base + '.vue', base]) {
            if (exists.has(toKey(c))) { deps.add(toKey(c)); break; }
          }
        }
        i = j + 1;
      } else i++;
    }
    graph.set(toKey(f), deps);
  }
  const idx = new Map(); const low = new Map(); const onSt = new Set(); const st = [];
  let c = 0; const out = [];
  function sc(v) {
    idx.set(v, c); low.set(v, c); c++; st.push(v); onSt.add(v);
    for (const w of graph.get(v) || []) {
      if (!graph.has(w)) continue;
      if (!idx.has(w)) { sc(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (onSt.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const comp = []; let w;
      do { w = st.pop(); onSt.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1 || (graph.get(v) || new Set()).has(v)) out.push(comp.sort());
    }
  }
  for (const v of graph.keys()) if (!idx.has(v)) sc(v);
  return out.map((scc) => scc.sort()).sort();
}

const allowlist = JSON.parse(fs.readFileSync(ALLOWLIST_PATH, 'utf8'));
const allowed = new Set(allowlist.map((scc) => JSON.stringify([...scc].sort())));
const found = await findValueCycles();
const unexpected = found.filter((scc) => !allowed.has(JSON.stringify(scc)));
if (process.argv.includes('--update')) {
  fs.writeFileSync(ALLOWLIST_PATH, JSON.stringify(found, null, 2) + '\n');
  console.log('allowlist updated: ' + found.length + ' SCC(s)');
  process.exit(0);
}
if (unexpected.length > 0) {
  console.error('NEW value import cycle(s) detected (not in allowlist):');
  for (const scc of unexpected) console.error(' - ' + scc.join(' <-> '));
  console.error('Break the cycle, or justify it in docs/arch-governance/decisions/ and re-run with --update.');
  process.exit(1);
}
console.log('no new value import cycles (' + found.length + ' allowlisted SCC(s))');
