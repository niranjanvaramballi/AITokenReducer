/* Receipt logic with no page code, so it can be tested in Node. Needs the engine (TM). */
(function (root) {
'use strict';
const TM = typeof module !== 'undefined' && module.exports ? require('../core/core.js') : root.TM;

/* ---------- secrets: hidden before anything else runs ---------- */
const SECRETS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
  ['AI key', /\bsk-[A-Za-z0-9_-]{20,}/g],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g],
  ['AWS key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['Google key', /\bAIza[A-Za-z0-9_-]{30,}/g],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['Stripe key', /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ['JWT', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
  ['URL password', /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]{3,}(?=@)/gi],
  /* values only: quoted text, or an unquoted run with a digit, so code such as password = getPassword() is left alone */
  ['password', /(\b[\w-]*(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*)(?:"[^"\n]{6,}"|'[^'\n]{6,}'|(?=[^\s"'`,;(){}]*\d)[^\s"'`,;(){}[\].]{6,}(?![\w.(]))/gi]
];
const maskSecrets = s => {
  let n = 0;
  for (const [name, re] of SECRETS) s = s.replace(re, (m, a) => {
    const pre = typeof a === 'string' ? a : '';
    const rest = m.slice(pre.length);
    if (/^["']?\[hidden /.test(rest)) return m;
    n++;
    const q = /^["']/.test(rest) ? rest[0] : '';
    return `${pre}${q}[hidden ${name}]${q}`;
  });
  return { text: s, count: n };
};

/* ---------- what kind of text is this? ---------- */
const kindOf = (text, name) => {
  if (TM.isJSON(text)) return 'json';
  const n = (name || '').toLowerCase();
  if (/\.(log|out)$/.test(n)) return 'logs';
  if (/\.(txt|md|markdown|csv)$/.test(n)) return 'prompt';
  const byName = n && TM.byFileName(n);
  if (byName && byName !== 'text') return 'code';
  const lines = text.slice(0, 20000).split('\n').filter(l => l.trim());
  const hits = lines.filter(l => /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}|^\[?\d{2}:\d{2}:\d{2}|^\s*(\[?(INFO|WARN(ING)?|ERROR|DEBUG|TRACE|FATAL)\b)|^\s+at .+\(?.+:\d+|^\s*File ".+", line \d+|^npm (ERR|error|warn)|\x1b\[/.test(l)).length;
  if (lines.length > 1 && hits / lines.length > .3) return 'logs';
  return TM.detect(text) === 'text' ? 'prompt' : 'code';
};

const SAFE = {
  code: { trail: 1, ind: 'keep', blank: 'collapse' },
  logs: { ansi: 1, dedupe: 1, trail: 1, ind: 'keep', blank: 'collapse' },
  prompt: { trail: 1, uni: 1, spaces: 1, ind: 'keep', blank: 'collapse' },
  json: { json: 1, ind: 'keep', blank: 'keep' }
};
const MORE = {
  code: { doc: 1, spaces: 1 }, logs: { longn: 160 }, prompt: { blank: 'remove' }, json: {}
};
const options = (kind, level) =>
  level === 'safe' ? { ...SAFE[kind] } :
  level === 'max' ? { ...TM.PRESETS[kind], ...MORE[kind], keepDir: 1 } :
  { ...TM.PRESETS[kind], ...(kind === 'json' ? { nulls: 0 } : {}), keepDir: 1 };

/* ---------- run one document ---------- */
/* off: Set of rule ids the person put back. count: token counter. */
function reduce(doc, { level = 'balanced', off = new Set(), mask = true, count = TM.est } = {}) {
  const src = String(doc.text).replace(/\r\n?/g, '\n');
  const kind = kindOf(src, doc.name), o = options(kind, level);
  const before = count(src), items = [];
  let s = src, prev = before, hidden = 0;
  if (mask) {
    const m = maskSecrets(s); hidden = m.count;
    if (hidden) { s = m.text; const now = count(s); items.push({ id: 'mask', name: 'Secrets hidden', saved: prev - now, fixed: true }); prev = now; }
  }
  const lang = (doc.name && TM.byFileName(doc.name)) || (kind === 'logs' || kind === 'prompt' ? 'text' : TM.detect(s));
  const start = s, run = kind === 'json' ? 'c' : lang;
  for (const { id } of TM.minimize('', o, run).steps) {
    const rule = TM.RULES.find(r => r[0] === id);
    let next; try { next = rule[2](s, o, run); } catch (e) { continue; }
    if (next === s) continue;
    const now = count(next), saved = prev - now;
    if (saved <= 0) continue;                       // a rule that costs tokens is not worth applying
    if (off.has(id)) { items.push({ id, name: rule[1], saved, off: true }); continue; }
    s = next; prev = now; items.push({ id, name: rule[1], saved });
  }
  return { name: doc.name, kind, lang, src, out: s, before, after: prev, items, hidden, start };
}

const combine = rs => {
  const by = new Map();
  for (const r of rs) for (const it of r.items) {
    const k = by.get(it.id) || { ...it, saved: 0 }; k.saved += it.saved; by.set(it.id, k);
  }
  const many = rs.length > 1 || (rs[0] && rs[0].name && rs[0].multi);
  const join = f => many ? rs.map(r => `--- ${r.name}\n${r[f].replace(/\n+$/, '')}\n`).join('\n') : rs.length ? rs[0][f] : '';
  return {
    before: rs.reduce((a, r) => a + r.before, 0), after: rs.reduce((a, r) => a + r.after, 0),
    hidden: rs.reduce((a, r) => a + r.hidden, 0),
    items: [...by.values()].sort((a, b) => !!a.off - !!b.off || b.saved - a.saved), src: join('src'), out: join('out')
  };
};

/* ---------- did every distinct error line survive? (logs only) ---------- */
const letters = l => l.replace(/[^A-Za-z]+/g, '');
const errorCheck = rs => {
  let total = 0, kept = 0;
  for (const r of rs) {
    if (r.kind !== 'logs') continue;
    const lines = new Set(r.start.split('\n').filter(l => /error|exception|fatal|panic|failed/i.test(l) && !/^\s*at /.test(l)).slice(0, 2000));
    const have = new Set(r.out.split('\n').map(l => letters(l.replace(/ \(×\d+.*\)$/, '').replace(/ …\(\+\d+\)$/, ''))));
    const list = [...have].filter(Boolean), seen = new Set();
    for (const l of lines) {
      const one = TM.minimize(l, { ansi: 1, ts: 1, ids: 1, b64: 1, uni: 1, spaces: 1 }, 'text').out;
      const k = letters(one), raw = letters(l);
      if (!k || seen.has(k)) continue; seen.add(k); total++;
      if (have.has(k) || have.has(raw) || list.some(h => h.length > 60 && (k.startsWith(h) || raw.startsWith(h)))) kept++;
    }
  }
  return { total, kept };
};

/* ---------- line diff (Myers), for "what was cut" ---------- */
function diff(a, b, maxD = 1500) {
  const A = a.split('\n'), B = b.split('\n'), eq = (i, j) => A[i].trim() === B[j].trim();
  let s = 0, ea = A.length, eb = B.length;
  while (s < ea && s < eb && eq(s, s)) s++;
  while (ea > s && eb > s && eq(ea - 1, eb - 1)) { ea--; eb--; }
  const N = ea - s, M = eb - s, out = [];
  const mid = [];
  if (N && M) {
    let V = new Map([[1, 0]]), trace = [], done = false;
    for (let d = 0; d <= Math.min(N + M, maxD) && !done; d++) {
      trace.push(new Map(V));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && (V.get(k - 1) ?? -1) < (V.get(k + 1) ?? -1)) ? V.get(k + 1) : V.get(k - 1) + 1;
        let y = x - k;
        while (x < N && y < M && eq(s + x, s + y)) { x++; y++; }
        V.set(k, x);
        if (x >= N && y >= M) { done = true; break; }
      }
    }
    if (!done) return null;
    let x = N, y = M;
    for (let d = trace.length - 1; d >= 0; d--) {
      const v = trace[d], k = x - y;
      const pk = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? k + 1 : k - 1;
      const px = v.get(pk) ?? 0, py = px - pk;
      while (x > px && y > py && x > 0 && y > 0) { x--; y--; mid.push([' ', B[s + y]]); }
      if (d > 0) { if (x === px) { y--; mid.push(['+', B[s + y]]); } else { x--; mid.push(['-', A[s + x]]); } }
    }
    mid.reverse();
  } else { for (let i = s; i < ea; i++) mid.push(['-', A[i]]); for (let j = s; j < eb; j++) mid.push(['+', B[j]]); }
  for (let i = 0; i < s; i++) out.push([' ', B[i]]);
  out.push(...mid);
  for (let j = eb; j < B.length; j++) out.push([' ', B[j]]);
  return out;
}

const monthly = (saved, price, perDay, people) => saved * price / 1e6 * perDay * people * 22;

const api = { reduce, combine, errorCheck, maskSecrets, kindOf, options, diff, monthly };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TR = api;
})(typeof window !== 'undefined' ? window : globalThis);
