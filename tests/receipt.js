/* Receipt logic tests. node tests/receipt.js */
const R = require('../receipt/logic.js');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log('FAIL ' + n, d === undefined ? '' : JSON.stringify(d)); } };
const run = (text, o, name) => R.reduce({ text, name }, o);

/* secrets: assembled here so no scanner mistakes this file for a leak */
const ai = 'sk-' + 'a1B2'.repeat(8), gh = 'ghp' + '_' + 'x9'.repeat(18), aws = 'AKIA' + 'ABCD1234EFGH5678';
for (const [n, s] of [['ai', ai], ['gh', gh], ['aws', aws]]) { const m = R.maskSecrets(`k ${s} end`); ok('masks ' + n, !m.text.includes(s) && m.count === 1 && / end$/.test(m.text), m); }
ok('masks quoted password', R.maskSecrets('password = "hunter2!x"').text === 'password = "[hidden password]"');
ok('masks json password', R.maskSecrets('{"db_password":"hunter2!x"}').text === '{"db_password":"[hidden password]"}', R.maskSecrets('{"db_password":"hunter2!x"}').text);
ok('masks env password', !R.maskSecrets('DB_PASSWORD=abc12345').text.includes('abc12345'));
ok('masks URL password', R.maskSecrets('postgres://bob:s3cretpw@db/x').text === 'postgres://bob:[hidden URL password]@db/x', R.maskSecrets('postgres://bob:s3cretpw@db/x').text);
for (const c of ['const password = getPassword();', 'if (password === user.password2) {}', 'password: string;', 'secret = cfg.secrets[0]', 'const apiKey = process.env.API_KEY_2;', 'maxTokens = 4096'])
  ok('leaves code alone: ' + c, R.maskSecrets(c).count === 0, R.maskSecrets(c).text);
ok('masking off keeps text', run('password="hunter2!x"', { mask: false }).out.includes('hunter2'));

/* kinds */
ok('json', R.kindOf('{"a":1}') === 'json');
ok('logs', R.kindOf('2026-01-01T10:00:00Z INFO a\n2026-01-01T10:00:01Z INFO b') === 'logs');
ok('code', R.kindOf('const a = 1; // x\nfunction f() {\n  return a;\n}') === 'code');
ok('prompt', R.kindOf('Hello, could you please look at this for me?') === 'prompt');
ok('file name wins', R.kindOf('x = 1', 'a.py') === 'code');

/* reduce */
const code = '// note\nconst a = "// keep";\n\n\nfunction f() {\n        return a; // hi\n}\n';
const b = run(code), s = run(code, { level: 'safe' });
ok('balanced drops comments, keeps strings', !b.out.includes('note') && b.out.includes('"// keep"'), b.out);
ok('safe keeps comments', s.out.includes('// note') && s.out.includes('// hi'));
ok('levels are ordered', run(code, { level: 'max' }).after <= b.after && b.after <= s.after);
const put = run(code, { off: new Set(['com']) });
ok('put back works', put.out.includes('// note') && put.items.some(i => i.id === 'com' && i.off));
for (const lv of ['safe', 'balanced', 'max']) for (const t of [code, '{"a":null,"b":[1,2]}', 'Hi Claude! Could you please help?', '2026-01-01T10:00:00Z ERROR x\n2026-01-01T10:00:01Z ERROR x']) {
  const r = run(t, { level: lv });
  ok('receipt adds up ' + lv, r.before - r.items.filter(i => !i.off).reduce((a, i) => a + i.saved, 0) === r.after, r);
  ok('never bigger ' + lv, r.after <= r.before);
}
ok('balanced JSON has the same data', JSON.stringify(JSON.parse(run('{ "a": null, "b": [ 1, "x  y" ] }').out)) === '{"a":null,"b":[1,"x  y"]}');
ok('empty input', run('').before === 0 && run('').out === '');

/* errors survive */
const log = ['2026-01-01T10:00:00Z INFO start', ...Array.from({ length: 30 }, (_, i) => `2026-01-01T10:00:${String(i).padStart(2, '0')}Z WARN retry ${i}`), '2026-01-01T10:01:00Z ERROR TypeError: bad thing 7', '2026-01-01T10:01:01Z FATAL payment failed id=9'].join('\n');
for (const level of ['safe', 'balanced', 'max']) { const r = run(log, { level }), e = R.errorCheck([r]); ok('errors kept ' + level, e.total === 2 && e.kept === 2, e); }
const broken = run(log); broken.out = 'INFO start'; ok('error check can fail', R.errorCheck([broken]).kept === 0);

/* diff */
const d = R.diff('a\nb\nc\nd', 'a\nc\nD\nd'), side = (x, y) => d.filter(z => z[0] !== y).map(z => z[1]).join('');
ok('diff rebuilds both sides', side('a', '+') === 'abcd' && side('b', '-') === 'acDd', d);
let seed = 7; const rnd = n => (seed = seed * 16807 % 2147483647) % n;
for (let t = 0; t < 300; t++) {
  const A = Array.from({ length: rnd(12) }, () => 'abc'[rnd(3)]), B = Array.from({ length: rnd(12) }, () => 'abc'[rnd(3)]);
  const x = R.diff(A.join('\n'), B.join('\n'));
  ok('random diff', x.filter(z => z[0] !== '+').map(z => z[1]).join('\n') === A.join('\n') && x.filter(z => z[0] !== '-').map(z => z[1]).join('\n') === B.join('\n'), [A, B, x]);
}
const c2 = R.combine([{ ...run(code, {}, 'a.js') }, { ...run('x = 1 # hi\n', {}, 'b.py') }]);
ok('files are joined with names', c2.out.includes('--- a.js') && c2.out.includes('--- b.py'));
ok('monthly', Math.abs(R.monthly(1000, 5, 20, 1) - 2.2) < 1e-9);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
