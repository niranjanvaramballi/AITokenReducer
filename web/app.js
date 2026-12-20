/* Page wiring for the token minimizer. The engine lives in core.js (window.TM). */
{
const $ = id => document.getElementById(id);
const BOX = ['com', 'keepDir', 'doc', 'trail', 'ansi', 'ts', 'ids', 'frames', 'dedupe', 'similar', 'uni', 'filler', 'spaces', 'json', 'nulls', 'b64'];
let fileLang = null;   // language implied by an opened file's name

/* language picker, grouped */
{
  const groups = {};
  for (const [k, v] of Object.entries(TM.SPECS)) (groups[v.group] = groups[v.group] || []).push([k, v.name]);
  $('lang').insertAdjacentHTML('beforeend', Object.entries(groups).map(([g, items]) =>
    `<optgroup label="${g}">${items.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</optgroup>`).join(''));
}

const SAMPLES = {
code: `/**
 * Fetches the user's ledger entries and computes a running balance.
 * @param {string} userId - The ID of the user
 * @returns {Promise<Entry[]>} entries with balance
 */
export async function getLedger(userId) {
    // Validate input before hitting the database
    if (!userId) {
        throw new Error("userId is required"); // fail fast
    }


    const rows = await db.query("SELECT * FROM entries WHERE user_id = $1", [userId]);

    /* Running balance: we iterate in order and
       accumulate the amount on each row */
    let balance = 0;
    return rows.map((row) => {
        balance += row.amount;   // amount can be negative
        return { ...row, balance };
    });
}
`,
logs: `2026-12-17T22:14:03.118Z INFO  [api] request started id=3f2b9c1e-8a4d-4b7e-9c11-2d5e6f708a91 path=/v1/ledger
2026-12-17T22:14:03.120Z DEBUG [db] pool acquire attempt 1
2026-12-17T22:14:03.221Z DEBUG [db] pool acquire attempt 2
2026-12-17T22:14:03.322Z DEBUG [db] pool acquire attempt 3
2026-12-17T22:14:03.423Z DEBUG [db] pool acquire attempt 4
2026-12-17T22:14:03.524Z WARN  [db] slow query 412ms commit=9f86d081884c7d659a2feaa0c55ad015a3bf4f1b
2026-12-17T22:14:03.530Z ERROR [api] TypeError: Cannot read properties of undefined (reading 'amount')
    at /srv/app/src/ledger.js:22:28
    at Array.map (<anonymous>)
    at getLedger (/srv/app/src/ledger.js:20:17)
    at Layer.handle [as handle_request] (/srv/app/node_modules/express/lib/router/layer.js:95:5)
    at next (/srv/app/node_modules/express/lib/router/route.js:149:13)
    at Route.dispatch (/srv/app/node_modules/express/lib/router/route.js:119:3)
    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)
2026-12-17T22:14:03.531Z INFO  [api] request finished status=500 duration=413ms
2026-12-17T22:14:03.531Z INFO  [api] request finished status=500 duration=413ms
`,
prompt: `Hi Claude! I hope you’re doing well. I was wondering if you could please help me out with something — basically I would like you to take a look at the function below and make sure that it is able to handle the case where a row is missing the “amount” field. It is important to note that this runs in production, so in order to be safe, I really want you to just add a guard and not change anything else. Could you please also explain, very briefly, why the error happens? Thank you so much in advance!`
};

const opt = () => {
  const o = {}; BOX.forEach(k => o[k] = $(k).checked);
  o.ind = $('ind').value; o.blank = $('blank').value; o.longn = +$('longn').value || 0;
  return o;
};

const fmt = n => n.toLocaleString();
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let lastOut = '';
const run = () => {
  const o = opt(), src = $('inp').value, pick = $('lang').value;
  const lang = pick !== 'auto' ? pick : fileLang || 'auto';
  const r = TM.minimize(src, o, lang);
  $('det').textContent = pick === 'auto' && src.trim()
    ? `Detected: ${TM.SPECS[r.lang].name.split(' / ').slice(0, 2).join(' / ')}${fileLang ? ' (file name)' : ''}` : '';
  lastOut = r.out; $('out').value = r.out;
  const sv = Math.max(0, r.before - r.after);
  $('tin').textContent = fmt(r.before); $('tout').textContent = fmt(r.after); $('tsv').textContent = fmt(sv);
  $('pct').textContent = r.before ? Math.round(sv / r.before * 100) + '%' : '0%';
  $('chars').textContent = src ? `${fmt(src.length)} → ${fmt(r.out.length)} characters` : '';
  const live = r.steps.filter(x => x.saved > 0), mx = Math.max(1, ...live.map(x => x.saved));
  $('brk').innerHTML = live.length
    ? live.map(x => `<div class="row"><span>${esc(x.name)}</span><span><i style="width:${(x.saved / mx * 100).toFixed(1)}%"></i></span><b>−${fmt(x.saved)}</b></div>`).join('')
    : `<div class="none">${src.trim() ? 'No rule removed anything yet. Try another preset.' : 'Paste something to see a breakdown.'}</div>`;
  try { localStorage.setItem('tm-opts', JSON.stringify({ ...o, lang: pick })); } catch (e) {}
};
let tmr; const later = () => { clearTimeout(tmr); tmr = setTimeout(run, $('inp').value.length > 200000 ? 400 : 120); };

const setOpts = P => {
  BOX.forEach(k => $(k).checked = !!P[k]);
  $('ind').value = P.ind || 'keep'; $('blank').value = P.blank || 'keep'; $('longn').value = P.longn || '';
};
const apply = p => {
  setOpts(TM.PRESETS[p]);
  document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.p === p));
  run();
};
const clearPreset = () => document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', 'false'));

const setInput = (text, label, sample) => {
  $('inp').value = text; $('smp').textContent = label || '';
  if (sample) $('smp').dataset.s = sample; else delete $('smp').dataset.s;
  run();
};
const loadSample = k => { fileLang = null; setInput(SAMPLES[k], `Sample ${k} input. Paste your own over it.`, k); };

document.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
  apply(c.dataset.p);
  if (!$('inp').value.trim() || $('smp').dataset.s) loadSample(['logs', 'prompt'].includes(c.dataset.p) ? c.dataset.p : 'code');
}));
document.querySelectorAll('.opts input,.opts select').forEach(e => e.addEventListener(e.type === 'number' ? 'input' : 'change', () => { clearPreset(); run(); }));
$('lang').addEventListener('change', run);
$('inp').addEventListener('input', () => { $('smp').textContent = ''; delete $('smp').dataset.s; later(); });

const openFile = async f => { fileLang = TM.byFileName(f.name); setInput(await f.text(), f.name); };
$('bclear').addEventListener('click', () => { fileLang = null; setInput(''); $('inp').focus(); });
$('bfile').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async e => { const f = e.target.files[0]; if (f) await openFile(f); e.target.value = ''; });
$('inp').addEventListener('dragover', e => e.preventDefault());
$('inp').addEventListener('drop', async e => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); await openFile(f); } });

const copy = async (txt, btn) => {
  const old = btn.textContent;
  try { await navigator.clipboard.writeText(txt); btn.textContent = 'Copied'; }
  catch (e) {
    const t = document.createElement('textarea'); t.value = txt; document.body.append(t); t.select();
    try { document.execCommand('copy'); btn.textContent = 'Copied'; } catch (x) { btn.textContent = 'Select and copy'; }
    t.remove();
  }
  setTimeout(() => btn.textContent = old, 1400);
};
$('bcopy').addEventListener('click', e => copy(lastOut, e.currentTarget));
$('bcopy2').addEventListener('click', e => copy($('rules').textContent, e.currentTarget));
$('buse').addEventListener('click', () => setInput(lastOut, 'Previous output'));

/* boot */
let saved = null;
try { saved = JSON.parse(localStorage.getItem('tm-opts')); } catch (e) {}
if (saved) {
  setOpts(saved);
  if (saved.lang && TM.SPECS[saved.lang]) $('lang').value = saved.lang;
  if (!('keepDir' in saved)) $('keepDir').checked = true;
  loadSample('code');
} else { apply('code'); loadSample('code'); }
}
