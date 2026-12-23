/* Page wiring for the token receipt. Engine: core.js (TM). Logic: logic.js (TR). */
{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(n).toLocaleString('en-US');
const money = n => n > 0 && n < .01 ? 'under $0.01' : '$' + n.toLocaleString('en-US', { minimumFractionDigits: n < 100 ? 2 : 0, maximumFractionDigits: n < 100 ? 2 : 0 });
const REPO = 'https://github.com/niranjanvaramballi/AITokenReducer';
const LINK = /(^|\.)github\.io$/.test(location.hostname) ? location.origin + location.pathname : REPO;

const SAMPLE = [
  ...Array.from({ length: 9 }, (_, i) => `2026-12-17T22:14:0${i}.${118 + i * 7}Z DEBUG [db] pool acquire attempt ${i + 1} request=3f2b9c1e-8a4d-4b7e-9c11-2d5e6f708a91`),
  '2026-12-17T22:14:09.402Z INFO  [db] connecting postgres://ledger:winter-2026-pw@db.internal/ledger',
  '2026-12-17T22:14:09.524Z WARN  [db] slow query 412ms commit=9f86d081884c7d659a2feaa0c55ad015a3bf4f1b',
  "2026-12-17T22:14:09.530Z ERROR [api] TypeError: Cannot read properties of undefined (reading 'amount')",
  '    at getLedger (/srv/app/src/ledger.js:20:17)',
  '    at Layer.handle [as handle_request] (/srv/app/node_modules/express/lib/router/layer.js:95:5)',
  '    at next (/srv/app/node_modules/express/lib/router/route.js:149:13)',
  '    at Route.dispatch (/srv/app/node_modules/express/lib/router/route.js:119:3)',
  '    at Layer.handle [as handle_request] (/srv/app/node_modules/express/lib/router/layer.js:95:5)',
  '    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)',
  ...Array.from({ length: 5 }, (_, i) => `2026-12-17T22:14:1${i}.001Z INFO  [api] request finished status=500 duration=${413 + i}ms`)
].join('\n');

let docs = [{ text: SAMPLE }], sample = true, level = 'balanced', off = new Set(), view = 'diff', undo = null, res = null, exact = null, skipped = 0;
const NOTES = {
  safe: 'Gentle removes only formatting and exact repeats. Comments and timestamps stay.',
  balanced: 'Balanced also removes comments, timestamps and library stack frames. Text inside code strings is not touched, except to hide secrets.',
  max: 'Maximum also drops docstrings, empty JSON fields and the ends of long log lines. Check the changes first.'
};
const KIND = { code: 'Code', logs: 'Logs', json: 'JSON', prompt: 'Prompt' };

/* one memo per rule step keeps typing quick */
const memo = new Map();
const count = s => {
  if (!exact || s.length > 400000) return TM.est(s);
  if (memo.has(s)) return memo.get(s);
  let n; try { n = exact(s); } catch (e) { return TM.est(s); }
  if (memo.size > 60) memo.clear();
  memo.set(s, n); return n;
};
const num = (id, d) => { const n = parseFloat($(id).value); return n >= 0 ? n : d; };

const run = () => {
  const big = docs.reduce((a, d) => a + d.text.length, 0) > 400000;
  const rs = docs.filter(d => d.text).map(d => TR.reduce(d, { level, off, count: big ? TM.est : count }));
  res = TR.combine(rs); res.rs = rs; res.exact = !!exact && !big;
  const saved = Math.max(0, res.before - res.after);
  res.pct = res.before ? Math.round(saved / res.before * 100) : 0; res.saved = saved;
  const kinds = [...new Set(rs.map(r => KIND[r.kind]))];
  res.kind = rs.length > 1 ? `${rs.length} files` : kinds[0] || '';
  $('rkind').textContent = rs.length ? res.kind + (sample ? ' (sample, paste yours)' : '') : 'Paste something to start';
  $('items').innerHTML = res.items.map(i => i.fixed
    ? `<div class="li"><span>${esc(i.name)}</span><b>${res.hidden}</b></div>`
    : `<button class="li" data-id="${esc(i.id)}" aria-pressed="${!i.off}"><span>${esc(i.name)}</span><b>${fmt(i.saved)}</b></button>`).join('')
    || `<p>${rs.length ? 'Nothing to cut. This is already lean.' : 'No items yet'}</p>`;
  $('tb').textContent = fmt(res.before); $('ta').textContent = fmt(res.after); $('pct').textContent = res.pct + '%';
  const e = TR.errorCheck(rs), bits = [];
  if (e.total) bits.push(e.kept === e.total ? (e.total > 1 ? `All ${e.total} distinct error lines kept` : 'The error line was kept') : `${e.total - e.kept} of ${e.total} error lines changed. Check them below.`);
  if (res.hidden) bits.push(`${res.hidden} secret${res.hidden > 1 ? 's' : ''} hidden`);
  $('chk').textContent = bits.join('. ');
  $('cnt').textContent = res.exact ? 'Counted with the o200k tokenizer' : 'Estimated token count';
  $('bcopy').disabled = $('bimg').disabled = $('bimgc').disabled = !rs.length;
  $('lnote').textContent = NOTES[level];
  cash(); drawView(); drawFiles();
};

const cash = () => {
  const per = num('per', 0), price = num('price', 0), ppl = num('ppl', 1), m = TR.monthly(res.saved, price, per, ppl);
  res.cash = m; res.cashNote = `at $${price}/1M tokens, ${fmt(per)} sends a day${ppl > 1 ? `, ${fmt(ppl)} people` : ''}`;
  $('cash').textContent = $('cash2').textContent = money(m); $('cashn').textContent = res.cashNote;
  const line = `${res.pct}% of what I was about to paste into my AI was waste: ${fmt(res.before)} tokens, and it only needed ${fmt(res.after)}.`;
  if ($('post').dataset.own !== '1') $('post').value = sample || !res.before
    ? `This prints a receipt for the tokens you waste on AI. Free, no signup, and your code stays in your browser.\n\n${LINK}`
    : `${line}\n\nGet your own token receipt. Free, and your code stays in your browser.\n\n${LINK}`;
  links();
};
const links = () => {
  const t = $('post').value, q = encodeURIComponent, title = sample ? 'I made a tool that prints a receipt for your wasted AI tokens' : `${res.pct}% of what I was sending my AI was wasted tokens`;
  $('sx').href = 'https://x.com/intent/post?text=' + q(t);
  $('sb').href = 'https://bsky.app/intent/compose?text=' + q(t);
  $('sr').href = `https://www.reddit.com/submit?title=${q(title)}&url=${q(LINK)}`;
  $('sl').href = 'https://www.linkedin.com/sharing/share-offsite/?url=' + q(LINK);
};

const drawView = () => {
  const v = $('view'), MAX = 1500;
  if (view === 'out') { v.textContent = res.out.slice(0, 200000) || ' '; return; }
  const d = res.src.length < 600000 ? TR.diff(res.src, res.out) : null;
  if (!d) { v.textContent = 'This is too large to compare line by line. Open "Smaller version" to read the result.'; return; }
  v.innerHTML = d.slice(0, MAX).map(([k, l]) => `<div class="${k === '-' ? 'del' : k === '+' ? 'add' : 'same'}">${esc(l.length > 600 ? l.slice(0, 600) + ' …' : l) || ' '}</div>`).join('')
    + (d.length > MAX ? `<div>${fmt(d.length - MAX)} more lines not shown</div>` : '');
};
const drawFiles = () => {
  const many = docs.some(d => d.name);
  $('files').hidden = !many; $('inp').hidden = many;
  if (many) {
    const got = new Map(res.rs.map(r => [r.name, r]));
    $('files').innerHTML = docs.slice(0, 300).map((d, i) => { const r = got.get(d.name); return `<li><span>${esc(d.name)}</span><b>${r ? `${fmt(r.before)} → ${fmt(r.after)}` : 'empty'}</b><button data-i="${i}" aria-label="Remove ${esc(d.name)}">✕</button></li>`; }).join('');
  }
  $('note').textContent = many ? `${docs.length} file${docs.length > 1 ? 's' : ''}${skipped ? `. ${fmt(skipped)} skipped: dependencies, lock files, .env, binaries, or over the size limit` : ''}.` : sample ? 'This is a sample log. Paste over it, or drop files here.' : '';
};

/* ---------- input ---------- */
const keep = () => { if (!sample && docs.some(d => d.text)) { undo = { docs, skipped }; $('bundo').hidden = false; } };
const setText = t => { docs = [{ text: t }]; skipped = 0; sample = false; $('inp').value = t; run(); };
let tm; $('inp').addEventListener('input', () => { sample = false; docs = [{ text: $('inp').value }]; clearTimeout(tm); tm = setTimeout(run, docs[0].text.length > 100000 ? 500 : 140); });
$('inp').addEventListener('focus', () => { if (sample) $('inp').select(); });
$('bclear').addEventListener('click', () => { keep(); off.clear(); setText(''); $('inp').focus(); });
$('bundo').addEventListener('click', () => { if (!undo) return; docs = undo.docs; skipped = undo.skipped; undo = null; $('bundo').hidden = true; sample = false; $('inp').value = docs[0].name ? '' : docs[0].text; run(); });

const SKIP = /(^|\/)(node_modules|\.git|dist|build|out|target|vendor|\.next|\.venv|venv|__pycache__|coverage|\.idea|\.vs)\/|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|composer\.lock|\.env[^/]*|\.DS_Store)$|\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tar|7z|rar|exe|dll|so|dylib|class|jar|war|wasm|woff2?|ttf|otf|eot|mp[34]|mov|avi|wav|vsix|msi|db|sqlite|bin|pem|key|p12|pfx|min\.js|map)$/i;
const addFiles = async list => {
  if (!list.length) return;
  $('note').textContent = `Reading ${fmt(list.length)} files…`;
  const add = []; let skip = 0, total = docs.filter(d => d.name).reduce((a, d) => a + d.text.length, 0);
  for (const { file, path } of list) {
    if (SKIP.test(path) || file.size > 1e6 || total + file.size > 4e6 || add.length >= 400) { skip++; continue; }
    try { const text = await file.text(); if (text.slice(0, 4000).includes('\0')) { skip++; continue; } total += text.length; add.push({ name: path, text }); } catch (e) { skip++; }
  }
  if (!add.length) { $('note').textContent = 'No readable text files there. Dependencies, .env, binaries and files over 1 MB are skipped.'; return; }
  keep();
  const old = docs.filter(d => d.name && !add.some(a => a.name === d.name));
  skipped = (old.length ? skipped : 0) + skip; docs = [...old, ...add]; sample = false; $('inp').value = ''; run();
};
const picked = e => { const l = [...e.target.files].map(file => ({ file, path: file.webkitRelativePath || file.name })); e.target.value = ''; addFiles(l); };
$('fpick').addEventListener('change', picked); $('dpick').addEventListener('change', picked);
$('bfiles').addEventListener('click', () => $('fpick').click()); $('bfolder').addEventListener('click', () => $('dpick').click());
$('files').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; keep(); docs = docs.filter((_, i) => i !== +b.dataset.i); if (!docs.length) docs = [{ text: '' }]; run(); });

const walk = async (en, base, acc) => {
  const path = base + en.name;
  if (acc.length > 3000 || SKIP.test(path + (en.isDirectory ? '/' : ''))) return;
  if (en.isFile) acc.push({ path, file: await new Promise((y, n) => en.file(y, n)) });
  else { const rd = en.createReader(); for (;;) { const l = await new Promise((y, n) => rd.readEntries(y, n)); if (!l.length) break; for (const x of l) await walk(x, path + '/', acc); } }
};
const drop = $('drop');
for (const t of ['dragenter', 'dragover']) drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); });
for (const t of ['dragleave', 'drop']) drop.addEventListener(t, () => drop.classList.remove('over'));
drop.addEventListener('drop', async e => {
  e.preventDefault();
  const en = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  const plain = [...e.dataTransfer.files].map(file => ({ file, path: file.name })), text = e.dataTransfer.getData('text');
  if (en.length) { const acc = []; try { for (const x of en) await walk(x, '', acc); addFiles(acc); } catch (x) { addFiles(plain); } }
  else if (plain.length) addFiles(plain); else if (text) { keep(); setText(text); }
});

/* ---------- controls ---------- */
const press = (box, b) => box.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
$('lvl').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; level = b.dataset.l; off.clear(); press($('lvl'), b); try { localStorage.setItem('tr-level', level); } catch (x) {} run(); });
$('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; view = b.dataset.v; press($('tabs'), b); $('view').setAttribute('aria-label', b.textContent); drawView(); });
$('items').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const id = b.dataset.id; off.has(id) ? off.delete(id) : off.add(id); run(); const n = $('items').querySelector(`[data-id="${id}"]`); if (n) n.focus(); });
for (const id of ['price', 'per', 'ppl']) $(id).addEventListener('input', () => { cash(); try { localStorage.setItem('tr-' + id, $(id).value); } catch (x) {} });
$('post').addEventListener('input', () => { $('post').dataset.own = '1'; links(); });

const say = (b, t) => { b.dataset.t = b.dataset.t || b.textContent; b.textContent = t; clearTimeout(b._t); b._t = setTimeout(() => b.textContent = b.dataset.t, 1800); };
const copy = async (t, b) => {
  try { await navigator.clipboard.writeText(t); say(b, 'Copied'); }
  catch (e) { const x = document.createElement('textarea'); x.value = t; document.body.append(x); x.select(); let k = false; try { k = document.execCommand('copy'); } catch (z) {} x.remove(); say(b, k ? 'Copied' : 'Copy blocked'); }
};
$('bcopy').addEventListener('click', e => copy(res.out, e.currentTarget));
$('bpost').addEventListener('click', e => copy($('post').value, e.currentTarget));

/* ---------- the shareable image: totals only, never the text or file names ---------- */
const draw = () => {
  const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), M = '"Sometype Mono",Consolas,monospace', ink = '#16130a', red = '#c8161d';
  g.fillStyle = '#ffd426'; g.fillRect(0, 0, W, H);
  const L = 150, R = W - 150, T = 70, B = H - 120, tooth = 30;
  const paper = dy => { g.beginPath(); g.moveTo(L, T + dy); g.lineTo(R, T + dy); g.lineTo(R, B + dy); for (let x = R; x > L; x -= tooth) { g.lineTo(x - tooth / 2, B + 18 + dy); g.lineTo(x - tooth, B + dy); } g.closePath(); g.fill(); };
  g.fillStyle = '#cf9f00'; paper(16); g.fillStyle = '#fffefa'; paper(0);
  const x1 = L + 50, x2 = R - 50, text = (s, x, y, f, col = ink, al = 'left') => { g.font = `${f} ${M}`; g.fillStyle = col; g.textAlign = al; g.fillText(s, x, y); };
  const pair = (a, b, y, f, col) => { text(a, x1, y, f, col); text(b, x2, y, f, col, 'right'); };
  const rule = y => { g.strokeStyle = ink; g.lineWidth = 4; g.setLineDash([14, 10]); g.beginPath(); g.moveTo(x1, y); g.lineTo(x2, y); g.stroke(); g.setLineDash([]); };
  text('TOKEN RECEIPT', W / 2, 160, '700 64px', ink, 'center');
  text(res.kind + (sample ? ' (sample)' : ''), W / 2, 210, '400 32px', '#5a554a', 'center'); rule(245);
  const live = res.items.filter(i => !i.off && !i.fixed), top = live.slice(0, live.length > 6 ? 5 : 6), rest = live.slice(top.length).reduce((a, i) => a + i.saved, 0);
  let y = 305; for (const i of top) { pair(i.name, fmt(i.saved), y, '400 36px'); y += 54; }
  if (rest) pair('Everything else', fmt(rest), y, '400 36px');
  if (!live.length) text('Nothing wasted. Lean!', W / 2, 400, '600 40px', ink, 'center');
  rule(625); pair('Pasted', fmt(res.before), 690, '600 40px'); pair('Needed', fmt(res.after), 745, '600 40px');
  text('WASTED', x1, 900, '700 52px', red); text(res.pct + '%', x2, 910, '700 170px', red, 'right');
  rule(960); pair('A month', money(res.cash), 1025, '700 46px'); text(res.cashNote, W / 2, 1075, '400 25px', '#5a554a', 'center');
  g.fillStyle = ink; for (let x = x1 + 90, k = 0; x < x2 - 90; k++) { const w = [4, 8, 3, 6, 10, 4][k * 7 % 6]; g.fillRect(x, 1105, w, 70); x += w + [5, 8, 4, 10][k * 5 % 4]; }
  const at = LINK.replace(/^https:\/\//, '').replace(/\/$/, ''); g.font = `600 32px ${M}`;
  text(at, W / 2, H - 38, `700 ${Math.min(34, Math.floor(34 * 940 / Math.max(940, g.measureText(at).width * 1.08)))}px`, ink, 'center');
  return c;
};
const blob = async () => { try { await Promise.all(['400', '600', '700'].map(w => document.fonts.load(`${w} 40px "Sometype Mono"`))); } catch (e) {} return new Promise(y => draw().toBlob(y, 'image/png')); };
const framed = () => { try { return !!(window.claude && window.claude.use); } catch (e) { return false; } };
$('bimg').addEventListener('click', async e => {
  const b = e.currentTarget, data = await blob();
  try {
    if (framed()) { const d = await window.claude.use('downloads'); if (!d) throw 0; await d.save({ filename: 'token-receipt.png', data }); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = 'token-receipt.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    say(b, 'Saved');
  } catch (x) { say(b, 'Not saved'); }
});
$('bimgc').addEventListener('click', async e => { const b = e.currentTarget; try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]); say(b, 'Copied'); } catch (x) { say(b, 'Copy blocked'); } });

/* ---------- start ---------- */
try {
  for (const id of ['price', 'per', 'ppl']) { const v = localStorage.getItem('tr-' + id); if (v) $(id).value = v; }
  const l = localStorage.getItem('tr-level'), b = l && $('lvl').querySelector(`[data-l="${CSS.escape(l)}"]`); if (b) { level = l; press($('lvl'), b); }
} catch (e) {}
$('inp').value = SAMPLE; run();
/* on claude.ai, a new version of the page reloads it: carry the open work across */
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot && hot.ready) {
  hot.snapshot(() => ({ docs: sample ? null : docs, skipped, level, off: [...off], post: $('post').dataset.own ? $('post').value : null }));
  hot.ready(d => {
    if (!d || !d.docs) return;
    docs = d.docs; skipped = d.skipped; sample = false; off = new Set(d.off); level = d.level;
    press($('lvl'), $('lvl').querySelector(`[data-l="${level}"]`)); $('inp').value = docs[0].name ? '' : docs[0].text;
    if (d.post) { $('post').value = d.post; $('post').dataset.own = '1'; }
    run();
  });
}
import('https://cdn.jsdelivr.net/npm/gpt-tokenizer@4.1.1/esm/encoding/o200k_base.js')
  .then(m => { exact = s => m.countTokens(s, { disallowedSpecial: new Set() }); exact('ok'); memo.clear(); run(); })
  .catch(() => { exact = null; });
}
