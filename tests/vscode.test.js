/* VS Code extension tests. Unpacks the built .vsix and loads the packaged extension.js against an
   in-memory stand-in for the `vscode` API (documents, editors, selections, clipboard, config, chat).
   node tests/vscode.test.js   (run scripts/build.js first) */
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), Module = require('module');
const ROOT = path.resolve(__dirname, '..');
const pkgVersion = require(path.join(ROOT, 'vscode', 'package.json')).version;
const VSIX = path.join(ROOT, 'dist', `token-minimizer-${pkgVersion}.vsix`);
const TM = require(path.join(ROOT, 'core', 'core.js'));

let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}${detail !== undefined ? '\n     ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- unpack the real package ---------- */
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vsix-'));
cp.execSync(`unzip -q "${VSIX}" -d "${DIR}"`);
const EXT = path.join(DIR, 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'package.json'), 'utf8'));

/* ---------- a small vscode stand-in ---------- */
class Position {
  constructor(line, character) { this.line = line; this.character = character; }
  compareTo(o) { return this.line - o.line || this.character - o.character; }
}
class Range {
  constructor(a, b, c, d) { if (a instanceof Position) { this.start = a; this.end = b; } else { this.start = new Position(a, b); this.end = new Position(c, d); } }
  get isEmpty() { return this.start.compareTo(this.end) === 0; }
}
class Selection extends Range {}
class Uri { constructor(p) { this.fsPath = p; this.path = p; } toString() { return 'file://' + this.fsPath; } static file(p) { return new Uri(p); } }
class Location { constructor(uri, range) { this.uri = uri; this.range = range; } }
class ThemeIcon { constructor(id) { this.id = id; } }

function makeDoc(text, languageId, fileName) {
  const doc = {
    text, languageId, fileName, uri: Uri.file(fileName), isUntitled: !fileName,
    get lineCount() { return doc.text.split('\n').length; },
    offsetAt(p) { const lines = doc.text.split('\n'); let o = 0; for (let i = 0; i < p.line; i++) o += lines[i].length + 1; return o + p.character; },
    positionAt(o) { const before = doc.text.slice(0, o).split('\n'); return new Position(before.length - 1, before[before.length - 1].length); },
    getText(r) { return r ? doc.text.slice(doc.offsetAt(r.start), doc.offsetAt(r.end)) : doc.text; }
  };
  return doc;
}
const state = { clipboard: '', config: {}, infos: [], warnings: [], statusMsgs: [], quickPick: null, infoChoice: undefined, executed: [], opened: [], shown: [], participants: [], statusItems: [], docsByPath: {} };
const listeners = { active: [], sel: [], change: [], conf: [] };
const on = (k) => (fn) => { listeners[k].push(fn); return { dispose() {} }; };
const commands = new Map();
const vscode = {
  Position, Range, Selection, Uri, Location, ThemeIcon,
  StatusBarAlignment: { Left: 1, Right: 2 }, ViewColumn: { Beside: -2 }, ConfigurationTarget: { Global: 1 },
  LanguageModelChatMessage: { User: (content) => ({ role: 'user', content }) },
  window: {
    activeTextEditor: null,
    createStatusBarItem() { const it = { text: '', tooltip: '', command: '', visible: false, show() { this.visible = true; }, hide() { this.visible = false; }, dispose() {} }; state.statusItems.push(it); return it; },
    showInformationMessage: async (m, ...items) => { state.infos.push(m); return state.infoChoice; },
    showWarningMessage: async (m) => { state.warnings.push(m); },
    setStatusBarMessage: (m) => { state.statusMsgs.push(m); return { dispose() {} }; },
    showQuickPick: async (items) => items.find((i) => i.label === state.quickPick),
    showTextDocument: async (doc, opts) => { state.shown.push({ doc, opts }); },
    onDidChangeActiveTextEditor: on('active'), onDidChangeTextEditorSelection: on('sel')
  },
  workspace: {
    getConfiguration: (section) => ({
      get: (k, d) => (`${section}.${k}` in state.config ? state.config[`${section}.${k}`] : d),
      update: async (k, v) => { state.config[`${section}.${k}`] = v; }
    }),
    openTextDocument: async (arg) => {
      if (arg instanceof Uri) return state.docsByPath[arg.fsPath];
      const d = makeDoc(arg.content, arg.language, ''); state.opened.push(d); return d;
    },
    asRelativePath: (uri) => String(uri.fsPath).replace(/^\/ws\//, ''),
    onDidChangeTextDocument: on('change'), onDidChangeConfiguration: on('conf')
  },
  env: { clipboard: { writeText: async (t) => { state.clipboard = t; }, readText: async () => state.clipboard } },
  commands: {
    registerCommand: (id, fn) => { commands.set(id, fn); return { dispose() {} }; },
    executeCommand: async (id, ...a) => { state.executed.push(id); return commands.has(id) ? commands.get(id)(...a) : undefined; }
  },
  chat: { createChatParticipant: (id, handler) => { const p = { id, handler, dispose() {} }; state.participants.push(p); return p; } }
};
const load = Module._load;
Module._load = function (req, ...rest) { return req === 'vscode' ? vscode : load.call(this, req, ...rest); };

function openEditor(text, languageId, fileName, selections = []) {
  const doc = makeDoc(text, languageId, fileName); state.docsByPath[fileName] = doc;
  const ed = {
    document: doc,
    selections: selections.length ? selections : [new Selection(0, 0, 0, 0)],
    async edit(cb) {
      const reps = []; cb({ replace: (r, t) => reps.push([doc.offsetAt(r.start), doc.offsetAt(r.end), t]) });
      reps.sort((a, b) => b[0] - a[0]).forEach(([s, e, t]) => { doc.text = doc.text.slice(0, s) + t + doc.text.slice(e); });
      return true;
    }
  };
  vscode.window.activeTextEditor = ed; listeners.active.forEach((f) => f(ed));
  return ed;
}
const run = (id, ...a) => commands.get(id)(...a);
const chat = async (prompt, { command, references = [], model } = {}) => {
  const out = [];
  const stream = { markdown: (s) => out.push(s), progress: () => {} };
  const res = await state.participants[0].handler({ prompt, command, references, model }, {}, stream, {});
  return { text: out.join(''), res };
};

const JS = `// header comment
/** jsdoc */
function add(a, b) {
    // eslint-disable-next-line no-console
    console.log("http://x.y // not a comment");   // trailing
    return a + b;
}
`;

(async () => {
  /* manifest consistency */
  const declared = new Set(manifest.contributes.commands.map((c) => c.command));
  const referenced = [...Object.values(manifest.contributes.menus).flat().filter((m) => m.command).map((m) => m.command), ...manifest.contributes.keybindings.map((k) => k.command)];
  check('manifest: every menu and key refers to a declared command', referenced.every((c) => declared.has(c)), referenced);
  check('manifest: engine is ^1.95.0 (needs chat participants with request.model)', manifest.engines.vscode === '^1.95.0');
  check('package: core.js inside the vsix is the tested engine', fs.readFileSync(path.join(EXT, 'core.js'), 'utf8') === fs.readFileSync(path.join(ROOT, 'core', 'core.js'), 'utf8'));

  const ext = require(path.join(EXT, 'extension.js'));
  const ctx = { subscriptions: [] };
  ext.activate(ctx);
  check('activate: registers every declared command', [...declared].every((c) => commands.has(c)), [...commands.keys()]);
  check('activate: registers @minify', state.participants.length === 1 && state.participants[0].id === manifest.contributes.chatParticipants[0].id);
  check('activate: one status bar item, opens the stats', state.statusItems.length === 1 && state.statusItems[0].command === 'tokenMinimizer.showStats');

  /* no editor */
  await run('tokenMinimizer.copy');
  check('copy with no editor warns', /open a file/.test(state.warnings.pop() || ''));

  /* whole file */
  openEditor(JS, 'javascript', '/ws/src/add.js');
  const r = await run('tokenMinimizer.copy');
  const expected = TM.minimize(JS, TM.presetOptions('code', true), 'c').out;
  check('copy: clipboard holds the minimized file', state.clipboard === expected, state.clipboard);
  check('copy: comments gone, string and directive kept', !/header comment|jsdoc|trailing/.test(state.clipboard) && state.clipboard.includes('"http://x.y // not a comment"') && state.clipboard.includes('eslint-disable-next-line'));
  check('copy: reports savings in the status bar', /Copied minimized file: .* → .* tokens \(−\d+%\)/.test(state.statusMsgs.pop()));
  check('copy: returns the result', r && r.after < r.before);

  /* directives setting */
  state.config['tokenMinimizer.keepDirectives'] = false;
  await run('tokenMinimizer.copy');
  check('keepDirectives=false drops eslint comment', !state.clipboard.includes('eslint-disable'));
  delete state.config['tokenMinimizer.keepDirectives'];

  /* selections, given in reverse order */
  const ed = openEditor('a = 1  # one\nb = 2  # two\nc = 3  # three\n', 'python', '/ws/m.py', [new Selection(2, 0, 2, 13), new Selection(0, 0, 0, 11)]);
  await run('tokenMinimizer.copy');
  check('copy: multiple selections joined in document order', state.clipboard === 'a = 1\nc = 3', JSON.stringify(state.clipboard));
  check('copy: says "selection"', /selection/.test(state.statusMsgs.pop()));

  /* markdown */
  ed.selections = [new Selection(1, 0, 2, 13)];
  await run('tokenMinimizer.copyMarkdown');
  check('markdown: file name, line range and fence', state.clipboard === 'm.py (lines 2-3)\n```python\nb = 2\nc = 3\n```\n', JSON.stringify(state.clipboard));
  openEditor('x = "```"\n', 'python', '/ws/f.py');
  await run('tokenMinimizer.copyMarkdown');
  check('markdown: longer fence when the code holds ```', state.clipboard.includes('````python\nx = "```"\n````'), state.clipboard);
  state.config['tokenMinimizer.includeFileName'] = false;
  await run('tokenMinimizer.copyMarkdown');
  check('markdown: no file name when turned off', state.clipboard.startsWith('````python'));
  delete state.config['tokenMinimizer.includeFileName'];

  /* explorer right-click passes a Uri */
  state.docsByPath['/ws/other.go'] = makeDoc('package main // pkg\n', 'go', '/ws/other.go');
  await run('tokenMinimizer.copy', Uri.file('/ws/other.go'));
  check('explorer: copies the clicked file, not the active editor', state.clipboard === 'package main\n', JSON.stringify(state.clipboard));

  /* open beside */
  openEditor(JS, 'javascript', '/ws/src/add.js');
  await run('tokenMinimizer.openBeside');
  check('open beside: new document with same language', state.opened.at(-1).text === expected && state.opened.at(-1).languageId === 'javascript');
  check('open beside: shown in the side column', state.shown.at(-1).opts.viewColumn === -2);

  /* replace in place + undo */
  const ed2 = openEditor(JS, 'javascript', '/ws/src/add.js');
  state.infoChoice = 'Undo';
  await run('tokenMinimizer.replace');
  check('replace: document now minimized', ed2.document.text === expected, ed2.document.text);
  check('replace: Undo button runs undo', state.executed.includes('undo'));
  state.infoChoice = undefined;
  const ed3 = openEditor('x = 1  # a\ny = 2  # b\n', 'python', '/ws/r.py', [new Selection(1, 0, 1, 10)]);
  await run('tokenMinimizer.replace');
  check('replace: only the selection changes', ed3.document.text === 'x = 1  # a\ny = 2\n', JSON.stringify(ed3.document.text));

  /* presets */
  state.quickPick = 'logs';
  check('choose preset: returns choice', (await run('tokenMinimizer.choosePreset')) === 'logs');
  check('choose preset: saved to settings', state.config['tokenMinimizer.preset'] === 'logs');
  state.config['tokenMinimizer.preset'] = 'code';
  openEditor('2026-12-18T10:00:00.000Z INFO started\n2026-12-18T10:00:01.000Z INFO started\n', 'log', '/ws/app.log');
  await run('tokenMinimizer.copy');
  check('auto preset: .log files use the logs rules', state.clipboard === 'INFO started (×2)\n', JSON.stringify(state.clipboard));
  state.config['tokenMinimizer.autoPreset'] = false;
  await run('tokenMinimizer.copy');
  check('auto preset off: configured preset used', state.clipboard.includes('2026-12-18T10:00:00'));
  delete state.config['tokenMinimizer.autoPreset'];

  /* stats */
  openEditor(JS, 'javascript', '/ws/src/add.js');
  state.infoChoice = 'Copy Minimized';
  const st = await run('tokenMinimizer.showStats');
  check('stats: message lists language and top rules', /Comments −\d+/.test(state.infos.at(-1)) && /Language: C/.test(state.infos.at(-1)), state.infos.at(-1));
  check('stats: Copy Minimized button copies', state.executed.includes('tokenMinimizer.copy') && state.clipboard === expected && st.after < st.before);
  state.infoChoice = undefined;

  /* status bar */
  listeners.sel.forEach((f) => f()); await sleep(400);
  const item = state.statusItems[0];
  check('status bar: shows before → after', item.visible && /^\$\(symbol-text\) \d[\d,.k]* → \d/.test(item.text), item.text);
  state.config['tokenMinimizer.maxLiveSizeKB'] = 16;
  openEditor('x'.repeat(20000), 'plaintext', '/ws/big.txt'); await sleep(400);
  check('status bar: large files measured on click only', /click to measure/.test(item.text), item.text);
  delete state.config['tokenMinimizer.maxLiveSizeKB'];
  state.config['tokenMinimizer.statusBar'] = false;
  listeners.conf.forEach((f) => f({ affectsConfiguration: () => true })); await sleep(400);
  check('status bar: hidden when turned off', !item.visible);
  delete state.config['tokenMinimizer.statusBar'];

  /* @minify */
  openEditor(JS, 'javascript', '/ws/src/add.js');
  let c = await chat('', { command: 'show' });
  check('@minify /show: shows minimized active file with savings', /Context after minimizing:.*tokens/.test(c.text) && c.text.includes('```javascript') && !c.text.includes('header comment'), c.text);
  check('@minify /show: returns token metadata', c.res.metadata.after < c.res.metadata.before);
  let sent = null;
  const model = { sendRequest: async (msgs) => { sent = msgs; return { text: (async function* () { yield 'It adds '; yield 'two numbers.'; })() }; } };
  c = await chat('what does this do?', { model });
  check('@minify: forwards the question with minimized context', sent && sent[0].content.startsWith('what does this do?') && sent[0].content.includes('function add(a, b)') && !sent[0].content.includes('header comment'), sent && sent[0].content);
  check('@minify: streams the model answer then the savings', c.text.startsWith('It adds two numbers.') && /context sent as .* tokens/.test(c.text), c.text);
  state.docsByPath['/ws/lib/util.py'] = makeDoc('# util\ndef f():\n    return 1  # one\n', 'python', '/ws/lib/util.py');
  c = await chat('', { references: [{ id: 'file', value: Uri.file('/ws/lib/util.py') }] });
  check('@minify: uses #file references', c.text.includes('lib/util.py\n```python\ndef f():\n return 1\n```'), c.text);
  c = await chat('', { references: [{ id: 'sel', value: new Location(Uri.file('/ws/lib/util.py'), new Range(1, 0, 2, 20)) }] });
  check('@minify: uses #selection ranges with line numbers', c.text.includes('lib/util.py (lines 2-3)'), c.text);
  c = await chat('explain', { model: { sendRequest: async () => { throw new Error('quota exceeded'); } } });
  check('@minify: model failure still returns the minimized context', /quota exceeded/.test(c.text) && c.text.includes('function add'), c.text);
  vscode.window.activeTextEditor = null;
  c = await chat('explain');
  check('@minify: asks for context when there is none', /Open a file, select some code, or attach/.test(c.text));

  console.log(`${pass} passed, ${fail} failed`);
  fs.rmSync(DIR, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
