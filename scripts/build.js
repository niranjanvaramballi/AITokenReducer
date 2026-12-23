/* Build everything into dist/:
     dist/token-minimizer-<version>.vsix          VS Code: Extensions view → … → Install from VSIX…
     dist/token-minimizer-textmason-<version>.zip  TextMason: Extensions → Install from .zip…
     dist/web/                                     the stand-alone page
   node scripts/build.js            (needs network once for npx @vscode/vsce) */
const fs = require('fs'), path = require('path'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..'), DIST = path.join(ROOT, 'dist');
const core = path.join(ROOT, 'core', 'core.js');
fs.rmSync(DIST, { recursive: true, force: true }); fs.mkdirSync(DIST);
for (const dir of ['vscode', 'textmason', 'web', 'receipt']) fs.copyFileSync(core, path.join(ROOT, dir, 'core.js'));
for (const f of ['LICENSE']) for (const dir of ['vscode', 'textmason']) fs.copyFileSync(path.join(ROOT, f), path.join(ROOT, dir, f));

const vs = require(path.join(ROOT, 'vscode', 'package.json'));
cp.execSync(`npx --yes @vscode/vsce@3 package --no-dependencies --allow-missing-repository --out "${path.join(DIST, `token-minimizer-${vs.version}.vsix`)}"`, { cwd: path.join(ROOT, 'vscode'), stdio: 'inherit' });

const tmv = require(path.join(ROOT, 'textmason', 'package.json')).version;
const zip = path.join(DIST, `token-minimizer-textmason-${tmv}.zip`);
cp.execSync(`zip -qrX "${zip}" token-minimizer -x "*/.DS_Store"`, { cwd: (() => {   // single top-level folder, as TextMason allows
  const stage = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tmz-'));
  fs.cpSync(path.join(ROOT, 'textmason'), path.join(stage, 'token-minimizer'), { recursive: true });
  return stage;
})() });
fs.cpSync(path.join(ROOT, 'web'), path.join(DIST, 'web'), { recursive: true });
console.log('\nBuilt:\n ' + fs.readdirSync(DIST).join('\n '));
