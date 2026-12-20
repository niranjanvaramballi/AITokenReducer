/* Test runner: node tests/run.js   (no dependencies)
   For every fixture and preset it checks:
     1. comments listed in `drop` are gone
     2. text listed in `keep` survives byte-for-byte
     3. running it again changes nothing (idempotent)
     4. file-extension and content detection pick the right language
     5. where a compiler/interpreter exists, original and minimized code print the same output */
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const TM = require('../core/core.js');
const FIX = require('./fixtures.js');

const has = c => { try { cp.execSync(`command -v ${c}`, { stdio: 'ignore' }); return true; } catch (e) { return false; } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-'));
const py = (code) => `python3 -c ${JSON.stringify(code)}`;
const SQLITE = `import sqlite3,sys
c=sqlite3.connect(':memory:');buf=''
for line in open(sys.argv[1]):
    buf+=line
    if sqlite3.complete_statement(buf):
        r=c.execute(buf).fetchall();buf=''
        if r: print(r)`;
fs.writeFileSync(path.join(TMP, 'sqlite_run.py'), SQLITE);

const RUN = {
  node:   { need: 'node',    cmd: f => `node ${f}` },
  tsc:    { need: 'tsc',     cmd: f => `tsc --noEmit --target es2020 --lib es2020,dom ${f} && echo ok` },
  c:      { need: 'gcc',     cmd: f => `gcc -w ${f} -o ${f}.bin && ${f}.bin` },
  cpp:    { need: 'g++',     cmd: f => `g++ -w ${f} -o ${f}.bin && ${f}.bin` },
  java:   { need: 'java',    cmd: f => `java ${f}` },
  go:     { need: 'go',      cmd: f => `go run ${f}` },
  rust:   { need: 'rustc',   cmd: f => `rustc -A warnings -o ${f}.bin ${f} && ${f}.bin` },
  php:    { need: 'php',     cmd: f => `php ${f}` },
  python: { need: 'python3', cmd: f => `python3 ${f}` },
  bash:   { need: 'bash',    cmd: f => `bash ${f}` },
  perl:   { need: 'perl',    cmd: f => `perl ${f}` },
  ruby:   { need: 'ruby',    cmd: f => `ruby ${f}` },
  sqlite: { need: 'python3', cmd: f => `python3 ${path.join(TMP, 'sqlite_run.py')} ${f}` },
  yaml:   { need: 'python3', cmd: f => py(`import yaml,json;print(json.dumps(yaml.safe_load(open('${f}')),sort_keys=True))`) },
  make:   { need: 'make',    cmd: f => `make -s -f ${f}` },
  nasm:   { need: 'nasm',    cmd: f => `nasm -f elf64 ${f} -o ${f}.o && echo assembled` }
};
const exec = cmd => { try { return { ok: true, out: cp.execSync(cmd, { cwd: TMP, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }).toString() }; } catch (e) { return { ok: false, out: (e.stdout || '') + (e.stderr || '') }; } };

let pass = 0, fail = 0, skipped = new Set();
const results = [];
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; results.push(`FAIL ${name}${detail ? '\n     ' + detail : ''}`); } };

for (const f of FIX) {
  const byName = TM.byFileName(f.file) || TM.detect(f.src);
  check(`${f.id}: file name ${f.file} → ${f.lang}`, byName === f.lang, `got ${byName}`);
  if (f.detect) { const d = TM.detect(f.src); check(`${f.id}: content detection → ${f.detect}`, d === f.detect, `got ${d}`); }

  for (const preset of ['code', 'max']) {
    const opts = TM.PRESETS[preset];
    const r = TM.minimize(f.src, opts, f.lang);
    const tag = `${f.id} [${preset}]`;
    for (const d of f.drop.concat(preset === 'max' ? f.dropMax || [] : [])) check(`${tag}: drops ${JSON.stringify(d)}`, !r.out.includes(d), r.out);
    for (const k of f.keep) check(`${tag}: keeps ${JSON.stringify(k)}`, r.out.includes(k), r.out);
    const again = TM.minimize(r.out, opts, f.lang).out;
    check(`${tag}: idempotent`, again === r.out, again);
    check(`${tag}: saves tokens`, r.after < r.before, `${r.before} -> ${r.after}`);

    if (f.run) {
      const R = RUN[f.run];
      if (!has(R.need)) { skipped.add(`${f.id} (${R.need} not installed)`); continue; }
      const dir = fs.mkdtempSync(path.join(TMP, f.id + '-'));
      const a = path.join(dir, 'orig'), b = path.join(dir, 'min');
      fs.mkdirSync(a); fs.mkdirSync(b);
      const fa = path.join(a, f.file), fb = path.join(b, f.file);
      fs.writeFileSync(fa, f.src); fs.writeFileSync(fb, r.out);
      const ra = exec(R.cmd(fa)), rb = exec(R.cmd(fb));
      check(`${tag}: original runs (${f.run})`, ra.ok, ra.out);
      check(`${tag}: minimized runs (${f.run})`, rb.ok, rb.out + '\n--- minimized ---\n' + r.out);
      check(`${tag}: same output before/after`, ra.out === rb.out, `before: ${JSON.stringify(ra.out)}\n     after:  ${JSON.stringify(rb.out)}`);
    }
  }
}

/* ---------- non-code rules ---------- */
const P = TM.PRESETS;
{
  const log = `2026-12-17T22:14:03.118Z INFO request id=3f2b9c1e-8a4d-4b7e-9c11-2d5e6f708a91
2026-12-17T22:14:03.120Z DEBUG attempt 1
2026-12-17T22:14:03.221Z DEBUG attempt 2
2026-12-17T22:14:03.322Z DEBUG attempt 3
    at handler (/srv/app/src/a.js:1:1)
    at next (/srv/app/node_modules/express/lib/router/route.js:149:13)
    at Route.dispatch (/srv/app/node_modules/express/lib/router/route.js:119:3)
  File "/usr/lib/python3.12/site-packages/x.py", line 3
\x1b[31mred\x1b[0m commit=9f86d081884c7d659a2feaa0c55ad015a3bf4f1b`;
  const r = TM.minimize(log, P.logs, 'text');
  check('logs: timestamps removed', !/2026-12-17T/.test(r.out), r.out);
  check('logs: uuid shortened', r.out.includes('id=3f2b9c1e\n') || r.out.includes('id=3f2b9c1e '), r.out);
  check('logs: similar lines collapsed', r.out.includes('attempt 1 (×3, numbers vary)'), r.out);
  check('logs: app frame kept', r.out.includes('/srv/app/src/a.js'), r.out);
  check('logs: library frames collapsed', r.out.includes('... 3 library frames'), r.out);
  check('logs: site-packages frame collapsed', !r.out.includes('site-packages'), r.out);
  check('logs: ansi removed', !r.out.includes('\x1b'), r.out);
  check('logs: hash shortened', r.out.includes('commit=9f86d08') && !r.out.includes('9f86d081884'), r.out);
}
{
  const p = `Hi Claude! I hope you're doing well. Could you please refactor this? I would like you to keep \`just\` as is.\n\n\`\`\`js\n// please keep me\nconst really = 1;\n\`\`\`\nThank you so much!`;
  const r = TM.minimize(p, P.prompt, 'text');
  check('prompt: greeting removed', !/Hi Claude|hope you/.test(r.out), r.out);
  check('prompt: sentence re-capitalised', r.out.startsWith('Refactor this?'), r.out);
  check('prompt: inline code untouched', r.out.includes('`just`'), r.out);
  check('prompt: fenced code untouched', r.out.includes('// please keep me\nconst really = 1;'), r.out);
  check('prompt: thanks removed', !/Thank you/.test(r.out), r.out);
  check('prompt: smart quotes normalised', TM.minimize('“hi” — it’s…', P.prompt, 'text').out === '"hi" - it\'s...');
}
{
  const j = JSON.stringify({ a: 1, b: null, c: [], d: { e: '' }, f: [1, { g: null }], url: 'http://x' }, null, 2);
  const r = TM.minimize(j, P.json, 'auto');
  check('json: minified + pruned', r.out === '{"a":1,"f":[1,{}],"url":"http://x"}', r.out);
  check('json: invalid JSON left alone', TM.minimize('{"a":1,', P.json, 'auto').out.startsWith('{"a":1,'));
  const big = 'data:image/png;base64,' + 'A'.repeat(4000);
  check('b64: data URI replaced', TM.minimize(`x = "${big}"`, P.json, 'text').out === 'x = "data:image/png;base64,[3KB]"');
}
{
  const s = 'def f():\n    s = """\n        keep this indent\n    """\n    return s\n';
  const r = TM.minimize(s, { ind: 'one' }, 'py');
  check('indent: multi-line string content untouched', r.out.includes('        keep this indent\n    """'), r.out);
  check('indent: code re-indented', r.out.includes('\n return s'), r.out);
  const hs = 'main = do\n  let a = 1\n      b = 2\n  print (a + b)\n';
  check('indent: Haskell layout never changed', TM.minimize(hs, { ind: 'one' }, 'hs').out === hs);
  const mk = 'all:\n\techo hi\n';
  check('indent: Makefile keeps tabs', TM.minimize(mk, { ind: 'none' }, 'make').out === mk);
  check('spaces: strings untouched', TM.minimize('x = "a    b";   y = 1;', { spaces: 1 }, 'c').out === 'x = "a    b"; y = 1;');
  check('uni: string literals untouched', TM.minimize('s = "“quoted”" // “c”', { uni: 1 }, 'c').out === 's = "“quoted”" // "c"');
}
{
  check('estimate: empty is 0', TM.est('') === 0);
  check('estimate: monotonic', TM.est('hello world') < TM.est('hello world, how are you today?'));
  const keys = Object.keys(TM.SPECS);
  check(`specs: ${keys.length} language families`, keys.length >= 30);
}

console.log(results.join('\n'));
if (skipped.size) console.log('\nSkipped runtime checks: ' + [...skipped].join(', '));
console.log(`\n${pass} passed, ${fail} failed`);
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
