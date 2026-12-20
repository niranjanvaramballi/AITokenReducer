// Token Minimizer for VS Code. The engine (core.js) is shared with the web page and the TextMason extension.
const vscode = require('vscode');
const TM = require('./core.js');

const cfg = () => vscode.workspace.getConfiguration('tokenMinimizer');
const LOG_LANGS = new Set(['log', 'Log']);

/** Preset for a document: the configured one, or Logs / Prompt when autoPreset says the document is a log or prose. */
function presetFor(doc) {
  const c = cfg(); let name = c.get('preset', 'code');
  if (c.get('autoPreset', true) && doc) {
    const file = (doc.fileName || '').toLowerCase();
    if (LOG_LANGS.has(doc.languageId) || /\.(log|out)$/.test(file)) name = 'logs';
    else if (doc.languageId === 'plaintext' && /\.(txt|prompt)$/.test(file)) name = 'prompt';
  }
  return name;
}
const run = (text, doc) => TM.minimize(text, TM.presetOptions(presetFor(doc), cfg().get('keepDirectives', true)), TM.langForEditor(doc?.languageId, doc?.fileName));

/** The selected text (all selections, in order) or the whole document. */
function target(editor) {
  const doc = editor.document;
  const sels = editor.selections.filter((s) => !s.isEmpty).sort((a, b) => a.start.compareTo(b.start));
  if (sels.length) return { doc, text: sels.map((s) => doc.getText(s)).join('\n'), ranges: sels, whole: false };
  const all = new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length));
  return { doc, text: doc.getText(), ranges: [all], whole: true };
}
const relName = (doc) => (doc.isUntitled ? 'untitled' : vscode.workspace.asRelativePath(doc.uri, false));
const lineRange = (t) => (t.whole ? '' : ` (lines ${t.ranges[0].start.line + 1}-${t.ranges[t.ranges.length - 1].end.line + 1})`);
const fence = (text, lang) => { const ticks = '`'.repeat(Math.max(3, ...(text.match(/`{3,}/g) || []).map((m) => m.length + 1))); return `${ticks}${lang || ''}\n${text.replace(/\n$/, '')}\n${ticks}`; };

async function fromCommandArg(uri) {          // explorer right-click passes the file's Uri
  if (!uri || !(uri instanceof vscode.Uri)) return null;
  const doc = await vscode.workspace.openTextDocument(uri);
  return { doc, text: doc.getText(), ranges: [], whole: true };
}
async function pick(uri) {
  const fromArg = await fromCommandArg(uri); if (fromArg) return fromArg;
  const ed = vscode.window.activeTextEditor;
  if (!ed) { vscode.window.showWarningMessage('Token Minimizer: open a file or select some text first.'); return null; }
  return target(ed);
}

function activate(context) {
  const reg = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  let last = null;   // last result, for Show Token Savings

  reg('tokenMinimizer.copy', async (uri) => {
    const t = await pick(uri); if (!t) return;
    const r = run(t.text, t.doc); last = r;
    await vscode.env.clipboard.writeText(r.out);
    vscode.window.setStatusBarMessage(`$(check) Copied minimized ${t.whole ? 'file' : 'selection'}: ${TM.summary(r)}`, 4000);
    return r;
  });

  reg('tokenMinimizer.copyMarkdown', async (uri) => {
    const t = await pick(uri); if (!t) return;
    const r = run(t.text, t.doc); last = r;
    const head = cfg().get('includeFileName', true) ? `${relName(t.doc)}${lineRange(t)}\n` : '';
    await vscode.env.clipboard.writeText(head + fence(r.out, t.doc.languageId === 'plaintext' ? '' : t.doc.languageId) + '\n');
    vscode.window.setStatusBarMessage(`$(check) Copied as Markdown: ${TM.summary(r)}`, 4000);
    return r;
  });

  reg('tokenMinimizer.openBeside', async (uri) => {
    const t = await pick(uri); if (!t) return;
    const r = run(t.text, t.doc); last = r;
    const doc = await vscode.workspace.openTextDocument({ content: r.out, language: t.doc.languageId });
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: true });
    vscode.window.setStatusBarMessage(`Token Minimizer: ${TM.summary(r)}`, 4000);
    return r;
  });

  reg('tokenMinimizer.replace', async () => {
    const ed = vscode.window.activeTextEditor; if (!ed) return;
    const t = target(ed);
    const results = t.ranges.map((range) => run(t.doc.getText(range), t.doc));
    const ok = await ed.edit((b) => t.ranges.forEach((range, k) => b.replace(range, results[k].out)));
    if (!ok) return;
    const r = { before: results.reduce((a, x) => a + x.before, 0), after: results.reduce((a, x) => a + x.after, 0), steps: results.flatMap((x) => x.steps) };
    last = r;
    const choice = await vscode.window.showInformationMessage(`Minimized in place: ${TM.summary(r)}`, 'Undo');
    if (choice === 'Undo') await vscode.commands.executeCommand('undo');
    return r;
  });

  reg('tokenMinimizer.choosePreset', async () => {
    const cur = cfg().get('preset', 'code');
    const items = [
      ['code', 'Comments, indentation and blank lines. Safe for code.'],
      ['logs', 'Timestamps, IDs, repeated lines and library stack frames.'],
      ['prompt', 'Filler words and pleasantries in plain-text prompts.'],
      ['json', 'Minify JSON and drop null or empty fields.'],
      ['max', 'Everything in Code plus Python docstrings and double spaces.']
    ].map(([label, detail]) => ({ label, description: label === cur ? 'current' : '', detail }));
    const p = await vscode.window.showQuickPick(items, { placeHolder: 'Token Minimizer preset' });
    if (p) { await cfg().update('preset', p.label, vscode.ConfigurationTarget.Global); refresh(); }
    return p?.label;
  });

  reg('tokenMinimizer.showStats', async () => {
    const ed = vscode.window.activeTextEditor;
    const r = ed ? run(target(ed).text, ed.document) : last;
    if (!r) { vscode.window.showInformationMessage('Token Minimizer: open a file to measure it.'); return; }
    const top = r.steps.filter((s) => s.saved > 0).sort((a, b) => b.saved - a.saved).slice(0, 4).map((s) => `${s.name} −${TM.fmtN(s.saved)}`).join(', ');
    const choice = await vscode.window.showInformationMessage(`${TM.summary(r)}${top ? ` · ${top}` : ''}. Language: ${TM.SPECS[r.lang]?.name.split(' / ')[0] || r.lang}`, 'Copy Minimized');
    if (choice === 'Copy Minimized') await vscode.commands.executeCommand('tokenMinimizer.copy');
    return r;
  });

  /* ---------- status bar ---------- */
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  item.command = 'tokenMinimizer.showStats';
  context.subscriptions.push(item);
  let timer = null;
  function refresh() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const ed = vscode.window.activeTextEditor;
      if (!cfg().get('statusBar', true) || !ed) { item.hide(); return; }
      const t = target(ed);
      if (t.text.length > cfg().get('maxLiveSizeKB', 512) * 1024) {
        item.text = '$(symbol-text) tokens: click to measure'; item.tooltip = 'Token Minimizer: large file, not measured live'; item.show(); return;
      }
      const r = run(t.text, t.doc);
      item.text = `$(symbol-text) ${TM.fmtN(r.before)} → ${TM.fmtN(r.after)}`;
      item.tooltip = `Token Minimizer (${presetFor(t.doc)} preset): about ${TM.summary(r)} for the ${t.whole ? 'file' : 'selection'}. Click for details; Ctrl+Alt+M copies the minimized text.`;
      item.show();
    }, 300);
  }
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.window.onDidChangeTextEditorSelection(refresh),
    vscode.workspace.onDidChangeTextDocument((e) => { if (e.document === vscode.window.activeTextEditor?.document) refresh(); }),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('tokenMinimizer')) refresh(); }),
    { dispose: () => clearTimeout(timer) }
  );
  refresh();

  /* ---------- @minify in Copilot Chat ---------- */
  if (vscode.chat?.createChatParticipant) {
    const participant = vscode.chat.createChatParticipant('tokenMinimizer.minify', (req, ctx, stream, token) => chatHandler(req, stream, token));
    participant.iconPath = new vscode.ThemeIcon('symbol-text');
    context.subscriptions.push(participant);
  }
  return { run, target };
}

/** Collect the context for @minify: #file / #selection references, else the active selection or file. */
async function chatSources(req) {
  const out = [];
  for (const ref of req.references || []) {
    const v = ref.value;
    if (v instanceof vscode.Uri) { const doc = await vscode.workspace.openTextDocument(v); out.push({ doc, text: doc.getText(), label: relName(doc) }); }
    else if (v instanceof vscode.Location) { const doc = await vscode.workspace.openTextDocument(v.uri); out.push({ doc, text: doc.getText(v.range), label: `${relName(doc)} (lines ${v.range.start.line + 1}-${v.range.end.line + 1})` }); }
    else if (typeof v === 'string' && v.trim()) out.push({ doc: null, text: v, label: ref.id || 'attached text' });
  }
  if (!out.length && vscode.window.activeTextEditor) {
    const t = target(vscode.window.activeTextEditor);
    out.push({ doc: t.doc, text: t.text, label: relName(t.doc) + lineRange(t) });
  }
  return out;
}

async function chatHandler(req, stream, token) {
  const sources = await chatSources(req);
  if (!sources.length) { stream.markdown('Open a file, select some code, or attach a `#file`, then ask again.'); return {}; }
  stream.progress('Minimizing context…');
  let before = 0, after = 0;
  const blocks = sources.map((s) => {
    const r = run(s.text, s.doc); before += r.before; after += r.after;
    return `${s.label}\n${fence(r.out, s.doc && s.doc.languageId !== 'plaintext' ? s.doc.languageId : '')}`;
  });
  const saved = summary({ before, after });
  if (req.command === 'show' || !req.prompt.trim()) {
    stream.markdown(`**Context after minimizing:** ${saved}\n\n${blocks.join('\n\n')}`);
    return { metadata: { before, after } };
  }
  if (!req.model?.sendRequest) { stream.markdown(`This VS Code version can't forward requests to a model. Here is the minimized context (${saved}):\n\n${blocks.join('\n\n')}`); return {}; }
  const prompt = `${req.prompt}\n\nContext (comments, blank lines and extra indentation were removed to save tokens; the code is otherwise unchanged):\n\n${blocks.join('\n\n')}`;
  try {
    const res = await req.model.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, token);
    for await (const part of res.text) stream.markdown(part);
    stream.markdown(`\n\n---\n*Token Minimizer: context sent as ${saved}.*`);
  } catch (e) {
    stream.markdown(`The model request failed: ${e?.message || e}. The minimized context (${saved}) is below so you can paste it elsewhere.\n\n${blocks.join('\n\n')}`);
  }
  return { metadata: { before, after } };
}
const summary = (r) => TM.summary(r);

function deactivate() {}
module.exports = { activate, deactivate, chatHandler };
