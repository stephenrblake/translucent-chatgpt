// Run with Node.js, Playwright and Microsoft Edge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const source = fs.readFileSync(path.join(__dirname, '..', 'translucent-chatgpt.wh.cpp'), 'utf8');
const js = source.split('R"JS(')[1].split(')JS"')[0];
const version = source.match(/^\/\/ @version\s+(\S+)/m)[1];

async function check(page, nested) {
  const editor = `<div data-composer-surface-variant="chat" id="editor"
    ${nested ? 'data-thread-scroll-footer' : ''}><div data-composer-body>Message</div></div>`;
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron">
    <style>
      body { margin:0 }
      #root { display:flex }
      aside { width:210px }
      main { flex:1; min-width:0; position:relative }
      .thread-scroll-container { height:580px; overflow:auto }
      #editor { position:${nested ? 'sticky' : 'absolute'}; bottom:30px; left:10%; width:80%; height:100px }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <aside class="app-shell-left-panel">Sidebar</aside>
      <main data-app-shell-main-surface>
        <div class="thread-scroll-container">
          <div><div data-thread-user-message-navigation-content>
            <div data-message-id="1" style="height:1600px">Chat</div>
          </div></div>
          ${nested ? editor : ''}
        </div>
        ${nested ? '' : editor}
      </main>
    </div>`);
  const samples = await page.evaluate(async ({ js, version }) => {
    const install = new Function('aeroSettings', 'windowSignature', 'location', js);
    const settings = ['balanced', 60, 60, true, true, true, true, true, false, true, true];
    install(settings, version + '/' + settings.join('/'), { origin: 'app://-', pathname: '/index.html' });
    const frame = () => new Promise(requestAnimationFrame);
    for (let i = 0; i < 6; i++) await frame();
    const zone = document.querySelector('filter[id^="aero-transcript-blur-"] feImage[result="zone"]');
    const editor = document.querySelector('#editor');
    const samples = [];
    // A full scan scheduled by ResizeObserver would be one frame late.
    for (const width of [140, 70, 0, 70, 140, 210]) {
      document.querySelector('aside').style.width = width + 'px';
      await frame();
      samples.push([Number(zone.getAttribute('width')), editor.getBoundingClientRect().width]);
    }
    document.dispatchEvent(new Event('windhawk-untinted-aero-release'));
    return samples;
  }, { js, version });
  assert(samples[2][1] > samples[5][1]);
  for (const [mask, editor] of samples) assert(Math.abs(mask - editor) < 2, JSON.stringify(samples));
  assert.equal(await page.locator('filter[id^="aero-transcript-blur-"]').count(), 0);
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    await Promise.all([false, true].map(async nested => {
      const page = await browser.newPage({ viewport: { width: 850, height: 600 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await check(page, nested);
      assert.deepEqual(errors, []);
    }));
    console.log('PASS sidebar collapse and expansion in two pages, sibling and nested composers');
  } finally {
    await browser.close();
  }
})();
