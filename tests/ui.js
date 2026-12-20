/* Page test: loads index.html with core.js + app.js in jsdom and drives it like a user.
   npm i jsdom && node tests/ui.js */
const { JSDOM } = require('jsdom');
const path = require('path');
const errs = [];
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) pass++; else { fail++; console.log('FAIL ' + n + (d ? '\n     ' + d : '')); } };
JSDOM.fromFile(path.join(__dirname, '..', 'web', 'index.html'), {
  runScripts: 'dangerously', resources: 'usable',
  beforeParse(w) { w.addEventListener('error', e => errs.push(e.message)); }
}).then(dom => dom.window.addEventListener('load', () => {
  const d = dom.window.document, $ = i => d.getElementById(i);
  const fire = (el, t) => el.dispatchEvent(new dom.window.Event(t, { bubbles: true }));
  check('no script errors', !errs.length, errs.join('; '));
  check('language list has 32 families', d.querySelectorAll('#lang option').length === 33);
  check('sample loads and shrinks', +$('tout').textContent.replace(/,/g, '') < +$('tin').textContent.replace(/,/g, ''));
  check('detects sample as C family', /Detected: C/.test($('det').textContent), $('det').textContent);
  d.querySelector('[data-p=logs]').click();
  check('logs preset loads log sample', $('out').value.includes('(×4, numbers vary)'), $('out').value);
  d.querySelector('[data-p=prompt]').click();
  check('prompt preset cuts filler', $('out').value.startsWith('Take a look'), $('out').value);
  $('inp').value = 'x = 1  # comment\ns = "# keep"\n'; fire($('inp'), 'input');
  d.querySelector('[data-p=code]').click();
  $('lang').value = 'py'; fire($('lang'), 'change');
  check('manual language: Python comment removed', $('out').value === 'x = 1\ns = "# keep"\n', JSON.stringify($('out').value));
  $('com').checked = false; fire($('com'), 'change');
  check('turning a rule off re-runs', $('out').value.includes('# comment'));
  check('preset chip cleared after manual change', !d.querySelector('.chip[aria-pressed=true]'));
  check('breakdown rendered', d.querySelectorAll('#brk .row').length > 0 || /No rule/.test($('brk').textContent));
  $('buse').click();
  check('use as input copies output', $('inp').value === $('out').value);
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}));
