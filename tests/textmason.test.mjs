/* TextMason extension tests, run against TextMason's own code (no mocks of the extension system):
     A. Electron build: install the built .zip with ExtensionService (src/main/extensions.mjs), which validates
        it, shows its permissions, and runs it in a forked extHost.mjs; then drive every command.
     B. Rust/Tauri build: lay out crates/tm-ext/host exactly as node.rs writes it and talk to main/launch.mjs over
        newline-delimited JSON, as hostproc.rs does.
   TEXTMASON_DIR=/path/to/TextMason node tests/textmason.test.mjs   (default: ../textmason next to this project) */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fork, spawn, execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMDIR = path.resolve(process.env.TEXTMASON_DIR || path.join(ROOT, '..', 'textmason'));
const require = createRequire(import.meta.url);
const TM = require(path.join(ROOT, 'core', 'core.js'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'textmason', 'package.json'), 'utf8'));
const ZIP = path.join(ROOT, 'dist', `token-minimizer-textmason-${pkg.version}.zip`);
const appVersion = JSON.parse(fs.readFileSync(path.join(TMDIR, 'package.json'), 'utf8')).version;

let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}${detail !== undefined ? '\n     ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(25); } return null; }

const JS = `// header comment
/** jsdoc */
function add(a, b) {
    // eslint-disable-next-line no-console
    console.log("http://x.y // not a comment");   // trailing
    return a + b;
}
`;
const EXPECTED = TM.minimize(JS, TM.presetOptions('code', true), 'c').out;

/* ---------- manifest, checked by TextMason's validator ---------- */
const { validateManifest } = await import(pathToFileURL(path.join(TMDIR, 'src', 'core', 'extManifest.mjs')).href);
const v = validateManifest(pkg, { appVersion });
check(`manifest valid for TextMason ${appVersion}`, v.errors.length === 0, v.errors);
check('manifest has no warnings', v.warnings.length === 0, v.warnings);
check('manifest asks only for clipboard', JSON.stringify(v.manifest?.permissions) === '["clipboard"]');
check('manifest refused by TextMason 0.1.0 (needs 0.2 API)', validateManifest(pkg, { appVersion: '0.1.0' }).errors.some((e) => /requires TextMason/.test(e)));

/* ---------- A. Electron: ExtensionService + forked extHost ---------- */
{
  const { ExtensionService } = await import(pathToFileURL(path.join(TMDIR, 'src', 'main', 'extensions.mjs')).href);
  const HOST = path.join(TMDIR, 'src', 'main', 'extHost.mjs');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-ud-'));
  const events = []; const forks = []; let clip = ''; let settings = {};
  const calls = { edit: [], executed: [], quickPick: null, message: (p) => p.items[0] ?? null };
  const renderer = {
    'message.show': (p) => { events.push({ msg: p.message }); return calls.message(p); },
    quickPick: (p) => (calls.quickPick == null ? null : p.items.findIndex((i) => i.label === calls.quickPick)),
    'editor.edit': (p) => { calls.edit.push(p); return true; },
    'command.execute': (p) => { calls.executed.push(p.command); return true; }
  };
  const svc = new ExtensionService({
    root: path.join(userData, 'extensions'), appVersion, restartDelay: 50, rendererTimeout: 2000,
    getSettings: () => settings, clipboard: { readText: () => clip, writeText: (t) => { clip = t; } },
    fork: () => {
      const cp = fork(HOST, [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }); forks.push(cp);
      return { postMessage: (m) => cp.connected && cp.send(m), on: (ev, fn) => cp.on(ev, fn), kill: () => { if (cp.connected) cp.disconnect(); setTimeout(() => cp.kill(), 2000).unref(); return true; } };
    },
    emit: (e) => {
      events.push(e);
      if (e.type === 'request' && renderer[e.method]) setImmediate(() => { try { svc.respond(e.rid, { result: renderer[e.method](e.params) }); } catch (err) { svc.respond(e.rid, { error: err.message }); } });
    }
  });
  const status = () => events.filter((e) => e.type === 'notify' && e.method === 'status.update').map((e) => e.params).at(-1);
  const logs = () => events.filter((e) => e.type === 'log').map((e) => e.text).join('\n');
  try {
    const info = await svc.inspect(ZIP);
    check('A: zip accepted by inspect()', info.id === 'niranjanvaramballi.token-minimizer', info);
    check('A: confirmation shows clipboard permission and code', JSON.stringify(info.permissions.map((x) => x.id)) === '["clipboard"]' && /clipboard/i.test(info.permissions[0].description) && info.hasCode === true, info.permissions);
    await svc.install(info.token);
    await svc.activate('onStartup');
    const active = await until(() => svc.list().find((x) => x.id === info.id)?.state === 'active');
    check('A: activates on startup', active, logs());
    const c = await svc.contributions();
    check('A: commands appear in the palette', ['tokenMinimizer.copy', 'tokenMinimizer.copyMarkdown', 'tokenMinimizer.replace', 'tokenMinimizer.choosePreset', 'tokenMinimizer.showStats'].every((id) => c.commands.some((x) => x.id === id)), c.commands);
    check('A: editor context menu entries', (c.menus?.['editor/context'] || []).length === 3, c.menus);
    check('A: Ctrl+Alt+M bound', c.keybindings.some((k) => k.command === 'tokenMinimizer.copy' && k.key === 'Ctrl+Alt+M'), c.keybindings);

    check('A: copy with no document returns null', (await svc.executeCommand('tokenMinimizer.copy')) === null);
    check('A: copy with no document warns', await until(() => events.some((e) => /open a file/.test(e.msg || '')), 2000));

    const uri = 'file:///ws/src/add.js';
    svc.docEvent('docOpen', { uri, path: '/ws/src/add.js', languageId: 'javascript', version: 1, text: JS });
    svc.docEvent('active', { uri, selections: [{ startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }] });
    const st = await until(() => { const s = status(); return s && s.visible && /^Tokens \d.* → \d/.test(s.text) ? s : null; }, 4000);
    check('A: status bar shows Tokens before → after', !!st, status());
    check('A: status bar click opens stats', st?.command === 'tokenMinimizer.showStats');

    let r = await svc.executeCommand('tokenMinimizer.copy');
    check('A: copy puts the minimized file on the clipboard', clip === EXPECTED, clip);
    check('A: copy returns token counts and language', r && r.after < r.before && r.lang === 'c', r);
    check('A: copy reports savings', await until(() => events.some((e) => /Copied minimized file: .* tokens \(−\d+%\)/.test(e.msg || '')), 2000));

    svc.docEvent('active', { uri, selections: [{ startLineNumber: 3, startColumn: 1, endLineNumber: 7, endColumn: 2 }] });
    await sleep(50);
    await svc.executeCommand('tokenMinimizer.copyMarkdown');
    check('A: markdown copy of a selection with file name and lines', clip.startsWith('add.js (lines 3-7)\n```javascript\nfunction add(a, b) {') && clip.endsWith('}\n```\n') && !clip.includes('header comment'), clip);

    calls.message = (p) => (p.items.includes('Undo') ? 'Undo' : null);
    r = await svc.executeCommand('tokenMinimizer.replace');
    const ed = calls.edit.at(-1);
    check('A: replace edits the selected range', ed && ed.edits.length === 1 && ed.edits[0].range.startLineNumber === 3 && ed.edits[0].range.endLineNumber === 7, ed);
    check('A: replace text is minimized', ed && ed.edits[0].text === TM.minimize(JS.split('\n').slice(2, 7).join('\n'), TM.presetOptions('code'), 'c').out, ed?.edits[0].text);
    check('A: Undo button runs edit.undo (allowed command)', calls.executed.includes('edit.undo'), calls.executed);

    svc.docEvent('active', { uri, selections: [] });
    await sleep(50);
    await svc.executeCommand('tokenMinimizer.replace');
    const whole = calls.edit.at(-1).edits[0];
    check('A: replace without selection covers the whole document', whole.range.startLineNumber === 1 && whole.range.endLineNumber === 8 && whole.range.endColumn === 1 && whole.text === EXPECTED, whole);

    calls.message = (p) => p.items[0] ?? null;
    const stats = await svc.executeCommand('tokenMinimizer.showStats');
    check('A: stats lists rules and language', events.some((e) => /Comments −\d+.*Language: C/.test(e.msg || '')) && stats.steps.length > 0);
    check('A: stats Copy Minimized button copies', clip === EXPECTED);

    calls.quickPick = 'logs';
    check('A: choose preset returns the choice', (await svc.executeCommand('tokenMinimizer.choosePreset')) === 'logs');
    clip = '';
    await svc.executeCommand('tokenMinimizer.copy');
    check('A: chosen preset applies to the next copy', clip.includes('// header comment'), clip);
    calls.quickPick = 'code'; await svc.executeCommand('tokenMinimizer.choosePreset');

    const logUri = 'file:///ws/app.log';
    svc.docEvent('docOpen', { uri: logUri, path: '/ws/app.log', languageId: 'plaintext', version: 1, text: '2026-12-18T10:00:00.000Z INFO started\n2026-12-18T10:00:01.000Z INFO started\n' });
    svc.docEvent('active', { uri: logUri, selections: [] });
    await sleep(50);
    await svc.executeCommand('tokenMinimizer.copy');
    check('A: .log files use the logs preset automatically', clip === 'INFO started (×2)\n', JSON.stringify(clip));

    settings = { 'tokenMinimizer.keepDirectives': false };
    svc.docEvent('active', { uri, selections: [] }); await sleep(50);
    await svc.config?.(); svc.post?.({ t: 'event', name: 'config', data: { config: svc.config() } });
    await sleep(100);
    await svc.executeCommand('tokenMinimizer.copy');
    check('A: tokenMinimizer.keepDirectives setting is read', !clip.includes('eslint-disable'), clip);

    check('A: no errors in the Extensions log', !/error|failed/i.test(logs()), logs());
  } finally {
    await svc.stopHost(); for (const cp of forks) cp.kill();
    fs.rmSync(userData, { recursive: true, force: true });
  }
}

/* ---------- B. Rust/Tauri: crates/tm-ext host over stdin/stdout ---------- */
{
  const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-rust-host-'));
  const src = path.join(TMDIR, 'crates', 'tm-ext', 'host');
  fs.mkdirSync(path.join(hostDir, 'core')); fs.mkdirSync(path.join(hostDir, 'main'));
  fs.copyFileSync(path.join(src, 'extManifest.mjs'), path.join(hostDir, 'core', 'extManifest.mjs'));   // node.rs: put("core/extManifest.mjs")
  fs.copyFileSync(path.join(src, 'extHost.mjs'), path.join(hostDir, 'main', 'extHost.mjs'));
  fs.copyFileSync(path.join(src, 'launch.mjs'), path.join(hostDir, 'main', 'launch.mjs'));
  const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-rust-ext-'));
  execSync(`unzip -q "${ZIP}" -d "${extDir}"`);
  const dir = path.join(extDir, 'token-minimizer');

  const proc = spawn(process.execPath, [path.join(hostDir, 'main', 'launch.mjs')], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '', seq = 100, clip = '', stderr = '';
  const waiters = new Map(), notes = [], msgs = [];
  proc.stderr.on('data', (d) => { stderr += d; });
  const send = (m) => proc.stdin.write(JSON.stringify(m) + '\n');
  const call = (m) => new Promise((resolve, reject) => { const id = ++seq; waiters.set(id, { resolve, reject }); send({ ...m, id }); });
  proc.stdout.on('data', (d) => {
    buf += d; let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (!line) continue;
      const m = JSON.parse(line);
      if (m.t === 'res') { const w = waiters.get(m.id); waiters.delete(m.id); if (w) (m.error ? w.reject(new Error(m.error)) : w.resolve(m.result)); }
      else if (m.t === 'notify') notes.push(m);
      else if (m.t === 'req') {      // what the Rust Service answers for the renderer and the clipboard
        let result = null;
        if (m.method === 'clipboard.write') { clip = m.params.text; result = true; }
        else if (m.method === 'message.show') { msgs.push(m.params.message); result = null; }
        else if (m.method === 'editor.edit') result = true;
        send({ t: 'res', id: m.id, result });
      }
    }
  });
  try {
    await call({ t: 'init', key: 'k1', rootPath: '/ws', config: {}, extensions: [{ id: 'niranjanvaramballi.token-minimizer', dir, main: 'extension.js', activationEvents: ['onStartup'], permissions: ['clipboard'], commands: pkg.contributes.commands.map((x) => x.id) }] });
    const activated = await call({ t: 'activate', event: 'onStartup' });
    check('B: Rust host activates the extension', JSON.stringify(activated) === '["niranjanvaramballi.token-minimizer"]', { activated, stderr });
    const uri = 'file:///ws/main.rs';
    const RS = `// entry point\nfn main() {\n    let s = "// keep"; /* inline */\n    println!("{}", s);\n}\n`;
    send({ t: 'event', name: 'docOpen', data: { uri, path: '/ws/main.rs', languageId: 'rust', version: 1, text: RS } });
    send({ t: 'event', name: 'active', data: { uri, selections: [] } });
    await sleep(100);
    const r = await call({ t: 'call', method: 'executeCommand', params: { command: 'tokenMinimizer.copy', args: [] } });
    check('B: copy works through the Rust host protocol', clip === 'fn main() {\n let s = "// keep";\n println!("{}", s);\n}\n', JSON.stringify(clip));
    check('B: Rust document detected as Rust', r && r.lang === 'rust', r);
    const st = await until(() => notes.filter((n) => n.method === 'status.update').map((n) => n.params).find((p) => p.visible && /^Tokens/.test(p.text)), 3000);
    check('B: status bar item reaches the Rust side', !!st, notes.map((n) => n.method));
    check('B: every message carries the host key', notes.every((n) => n.k === 'k1'));
    const states = (await call({ t: 'call', method: 'status', params: {} }));
    check('B: extension reported active', states[0]?.state === 'active', states);
  } finally {
    proc.stdin.end(); await sleep(200); proc.kill();
    fs.rmSync(hostDir, { recursive: true, force: true }); fs.rmSync(extDir, { recursive: true, force: true });
  }
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
