// Run with Node.js, Playwright and Microsoft Edge.
const assert = require('node:assert/strict');
const checkBand = require('./check-header-band.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const source = fs.readFileSync(path.join(__dirname, '..', 'translucent-chatgpt.wh.cpp'), 'utf8');
const js = source.split('R"JS(')[1].split(')JS"')[0];

async function check(page, dark, scale) {
  const ink = dark ? 244 : 26;
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron" data-theme="${dark ? 'dark' : 'light'}">
    <style>
      :root { --color-surface: ${dark ? 'black' : 'white'} }
      .bg-surface, .bg-surface-card { background:var(--color-surface) }
      body { margin:0; zoom:${scale} }
      #root { position:relative; padding-top:10px }
      main { position:relative; isolation:isolate; height:400px }
      [data-app-shell-main-titlebar] { position:absolute; width:100%; height:48px }
      [data-app-shell-surface-backing] { position:absolute; inset:0 }
      #scroll { height:100%; overflow:auto; isolation:isolate; padding-top:12px }
      [data-sticky] { position:sticky; top:0; z-index:30; height:100px }
      [data-sticky]::before { content:""; position:absolute; inset:0; z-index:-1; background:var(--color-surface) }
      button { background:rgb(${ink} ${ink} ${ink}); width:90px; height:36px; margin:20px; border:none }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <div data-app-shell-surface-backing></div><div data-app-shell-main-titlebar></div>
      <main data-app-shell-main-surface><div data-space-browse>
        <div id="scroll" data-app-shell-inline-page-header>
          <div data-sticky data-expand-search><button aria-label="Create"></button></div>
          <div style="height:1200px">
            <div id="sites" class="mx-auto flex min-h-full w-full flex-1 flex-col bg-surface">
              <div data-appgen-row><span class="bg-surface">Preview</span></div>
            </div>
          </div>
        </div>
      </div></main>
    </div><div id="outside" class="min-h-full w-full flex-1 flex-col bg-surface"></div>`);
  await page.evaluate(js => {
    const install = new Function('aeroSettings', 'windowSignature', 'location', js);
    const opts = ['balanced', 10, 50, false, false, true, true, false, false, false, false];
    install(opts, 'test/' + opts.join('/'), { origin: 'app://-', pathname: '/index.html' });
  }, js);
  await page.waitForSelector('[data-aero-space-shared-header] [data-aero-space-sticky-header]');
  const fill = selector => page.locator(selector).evaluate(el => getComputedStyle(el).backgroundColor);
  const solid = dark ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)';
  assert.equal(await fill('#outside'), solid);
  assert.equal(await fill('#sites span'), solid);
  for (const content of ['<div class="bg-surface-card">Grid</div>', '']) {
    assert.equal(await fill('#sites'), 'rgba(0, 0, 0, 0)');
    await page.locator('#sites').evaluate((el, html) => el.innerHTML = html, content);
    if (content) assert.equal(await fill('#sites > div'), solid);
  }
  assert.equal(await fill('#sites'), 'rgba(0, 0, 0, 0)');
  for (const top of [0, 240]) {
    await page.evaluate(async top => {
      document.querySelector('#scroll').scrollTop = top;
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    }, top);
    const png = await page.locator('button').screenshot();
    const [pixel, alpha] = await page.evaluate(async data => {
      const img = new Image();
      img.src = data;
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img, 0, 0);
      const pixel = ctx.getImageData(20, 15, 1, 1).data[0];
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = getComputedStyle(document.querySelector('[data-sticky]'), '::before').backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      return [pixel, ctx.getImageData(0, 0, 1, 1).data[3]];
    }, 'data:image/png;base64,' + png.toString('base64'));
    assert.equal(pixel, ink, 'header tint changed the foreground');
    assert.equal(alpha, 0, 'the sticky backing must not double the surface tint');
    await checkBand(page);
  }
  await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  assert.equal(await fill('#sites'), solid);
  assert.equal(await page.locator('[data-aero-space-sticky-header],[data-aero-conversation-header],[data-aero-page-band]').count(), 0);
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage();
    for (const dark of [false, true]) for (const scale of [1, 1.25]) await check(page, dark, scale);
    console.log('PASS Space header pixels, tint, scrolling, light/dark, zoom and cleanup');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
