// The rewritten app rules must style exactly the same elements, follow late
// style sheets, and return to the originals when the mod stops.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { js } = require('./mod-source.cjs');

const broad = [
  'body:has(> .printDocument-x) > :not(.printDocument-x)',
  '.event-x:not(:hover, :focus-within) .eventBody-x:has(> .listen-x) > :first-child',
];
// Close lookalikes that must stay as they are.
const kept = [
  '.a:has(> .b) > .c',
  '.a:has(.b) > :first-child',
  '.a:has(> .b) :first-child',
  '.a:has(> .b) > :first-child, .d',
  '.d, .a:has(> .b) > :first-child',
  '.a:has(> .b, > .c) > :first-child',
];
const css = `${kept.map(s => s + '{color:red}').join('')}
  @media print {${broad[0]} {display:none !important}}
  @media all {${broad[1]} {color:blue}}`;

async function install(page, performance) {
  await page.setContent(`<!doctype html><html data-codex-window-type="electron" data-codex-os="win32">
    <head><style id="app">${css}</style></head><body><div data-app-shell-frame></div></body></html>`);
  await page.evaluate(() => {
    window.rules = sheet => {
      const out = [];
      (function walk(list) {
        for (const r of list) { if (r.selectorText) out.push(r.selectorText); if (r.cssRules) walk(r.cssRules); }
      })(sheet.cssRules);
      return out;
    };
  });
  const original = await page.evaluate(() => rules(document.querySelector('#app').sheet));
  await page.evaluate(({ js, performance }) => {
    const opts = ['balanced', 10, 50, true, true, true, true, true, false, true, performance];
    new Function('aeroSettings', 'windowSignature', 'location', js)(
      opts, 'test/' + opts.join('/'), { origin: 'app://-', pathname: '/index.html' });
  }, { js, performance });
  return original;
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const read = () => page.evaluate(() => rules(document.querySelector('#app').sheet));

    let original = await install(page, false);
    assert.deepEqual(await read(), original, 'Rules changed with performance tweaks off');

    original = await install(page, true);
    const now = await read();
    const pairs = original.map((before, i) => [before, now[i]]).filter(([a, b]) => a !== b);
    assert.deepEqual(pairs.map(p => p[0]), broad);

    const result = await page.evaluate(pairs => {
      let layouts = 0, matches = 0;
      for (const [before, after] of pairs) {
        const print = before.startsWith('body');
        const child = print ? 'printDocument-x' : 'listen-x';
        const parts = ['<i></i>', `<b class="${child}"></b>`, `<u><s class="${child}"></s></u>`];
        for (let size = 0; size <= 4; size++) for (let n = 0; n < 3 ** size; n++) {
          let html = '';
          for (let i = 0, x = n; i < size; i++, x = Math.floor(x / 3)) html += parts[x % 3];
          const doc = new DOMParser().parseFromString(print ? html :
            `<div class="event-x"><div class="eventBody-x">${html}</div></div>`, 'text/html');
          const a = [...doc.querySelectorAll(before)], b = [...doc.querySelectorAll(after)];
          if (a.length !== b.length || a.some((e, i) => e !== b[i])) throw Error(after + ' differs for ' + html);
          layouts++; matches += a.length;
        }
      }
      return { layouts, matches };
    }, pairs);
    assert.equal(result.layouts, 242);
    assert.ok(result.matches > 100);

    const late = await page.evaluate(async css => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = URL.createObjectURL(new Blob([css], { type: 'text/css' }));
      await new Promise((ok, fail) => { link.onload = ok; link.onerror = fail; document.head.append(link); });
      const style = document.createElement('style');
      style.textContent = css;
      document.head.append(style);
      await new Promise(requestAnimationFrame);
      window.late = [link, style];
      return window.late.map(el => rules(el.sheet));
    }, css);
    assert.deepEqual(late, [now, now], 'A late style sheet was missed');

    await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
    assert.deepEqual(await read(), original);
    assert.deepEqual(await page.evaluate(() => window.late.map(el => rules(el.sheet))), [original, original]);
    assert.deepEqual(errors, []);
    console.log('PASS Broad app rules are narrowed without changing their matches and restored on teardown');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
