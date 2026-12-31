// Headless fixtures for inline page headers and Settings dropdown components.
const assert = require('node:assert/strict');
const checkBand = require('./check-header-band.cjs');
const { chromium } = require('playwright');
const { js } = require('./mod-source.cjs');

// The sticky bar spans the pane but Page.Content is centered and narrower.
// Blurring an icon near either edge must not leave a vertical cut in the tint.
async function checkGutters(page) {
  const { left, right } = await page.locator('#results').boundingBox()
    .then(({x, width}) => ({left:Math.round(x), right:Math.round(x + width)}));
  const png = await page.screenshot({
    omitBackground: true, clip: { x: 0, y: 80, width: page.viewportSize().width, height: 2 },
    style: '#results { background: linear-gradient(blue,blue) left 16px center / 36px 100% no-repeat,' +
      'linear-gradient(red,red) right 16px center / 36px 100% no-repeat !important }',
  });
  const edges = await page.evaluate(async ({src, left, right}) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const alpha = x => ctx.getImageData(x, 0, 1, 1).data[3];
    return [ [alpha(left - 2), alpha(left + 1), alpha(left + 34)],
      [alpha(right + 1), alpha(right - 2), alpha(right - 35)] ];
  }, {src:'data:image/png;base64,' + png.toString('base64'), left, right});
  for (const [outside, edge, inside] of edges) {
    assert(Math.abs(outside - 153) <= 2, 'header tint missing in the gutter ' + edges);
    assert(Math.abs(edge - outside) < 5, 'blur cut off at content edge ' + edges);
    assert(inside > outside + 20 && inside < 245, 'expected blurred icons behind the bar ' + edges);
  }
}

async function check(page, dark, scale, opaque, grid) {
  const surface = dark ? 'black' : 'white';
  const trigger = 'class="justify-between bg-surface border-default" aria-haspopup="menu"';
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron" data-theme="${dark ? 'dark' : 'light'}">
    <style>
      :root { --color-surface:${surface} }
      body { margin:0; zoom:${scale} }
      #root { position:relative; padding-top:12px }
      [data-app-shell-surface-backing] { position:absolute; inset:0; pointer-events:none }
      main { position:relative }
      #scroll { height:360px; overflow-x:hidden; overflow-y:auto; scrollbar-gutter:stable both-edges }
      [data-sticky] { position:sticky; top:-16px; z-index:30; height:205px }
      [data-sticky]::before { content:""; position:absolute; inset:0; z-index:-1; background:var(--color-surface) }
      #results { height:1500px; margin-inline:auto; max-width:calc(100% - 48px);
        background:repeating-linear-gradient(black 0 4px, white 4px 8px) }
      #results canvas { width:100%;height:100%;display:block;background:inherit }
      .bg-surface { background:var(--color-surface) }
      button:enabled:hover, button[data-state=open] { background:lime }
      button:disabled { opacity:.5 }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
    <div data-app-shell-surface-backing></div><main data-app-shell-main-surface>
      <div class="${grid ? '@container/' + grid : ''}" style="display:flex;flex-direction:column;overflow:hidden"><div style="display:flex;flex-direction:column;overflow:clip">
        <div id="scroll" data-app-shell-inline-page-header><div>
          <div data-sticky data-expand-search><button>Search</button></div>
          <div id="results" class="mx-auto w-full flex flex-1 flex-col">${grid ? '' : '<canvas></canvas>'}</div>
        </div></div>
      </div></div>
      <div data-settings-panel>
        <button id="preview" ${trigger}><span style="background:red">Theme</span></button>
        <button id="disabled" ${trigger} disabled>Accent</button>
        <button id="ordinary" class="bg-surface border-default justify-between">Action</button>
      </div>
      <button id="outside" ${trigger}>Outside</button>
    </main></div>`);
  const apply = () => page.evaluate(({js, opaque}) => {
    const install = new Function('aeroSettings', 'windowSignature', 'location', js);
    const opts = ['balanced', 10, 50, false, false, true, true, false, opaque, false, false];
    install(opts, 'test/' + opts.join('/'), { origin: 'app://-', pathname: '/index.html' });
  }, { js, opaque });
  await apply();
  const style = (selector, key = 'backgroundColor') =>
    page.locator(selector).evaluate((el, key) => getComputedStyle(el)[key], key);
  const alpha = selector => page.locator(selector).evaluate(el => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = getComputedStyle(el).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data[3];
  });
  assert.equal(await alpha('#preview'), 89);
  assert.equal(await alpha('#disabled'), 89);
  assert.equal(await style('#disabled', 'opacity'), '0.5');
  assert.equal(await style('#preview span'), 'rgb(255, 0, 0)');
  for (const id of ['#outside', '#ordinary']) assert.equal(await alpha(id), 255);
  await page.locator('#preview').hover();
  assert.equal(await style('#preview'), 'rgb(0, 255, 0)');
  await page.mouse.move(0, 0);
  await page.locator('#preview').evaluate(el => el.dataset.state = 'open');
  assert.equal(await style('#preview'), 'rgb(0, 255, 0)');
  await page.locator('#preview').evaluate(el => el.dataset.state = 'closed');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.ok(parseFloat(await style('#preview', 'outlineOffset')) > 0);
  for (const [height, top] of [[205, 0], [205, 240], [205, 450], [145, 450], [145, 620], [145, 0]]) {
    await page.evaluate(async ([height, top]) => {
      document.querySelector('[data-sticky]').style.height = height + 'px';
      document.querySelector('#results').style.marginTop = height === 145 ? '8px' : '0';
      document.querySelector('#scroll').scrollTop = top;
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    }, [height, top]);
    assert.equal(await style('[data-sticky]', 'filter'), 'none');
    const edges = await page.evaluate(() => {
      const scroller = document.querySelector('#scroll');
      const surface = document.querySelector('[data-app-shell-surface-backing]');
      const start = parseFloat(getComputedStyle(scroller).getPropertyValue('--aero-space-scrollbar-start'));
      const bounds = scroller.getBoundingClientRect();
      return [bounds.top - surface.getBoundingClientRect().top,
        bounds.top + start * scroller.currentCSSZoom - document.querySelector('[data-sticky]').getBoundingClientRect().bottom,
        getComputedStyle(surface).backgroundSize];
    });
    assert.ok(Math.abs(edges[0]) < 1 && Math.abs(edges[1]) < 1 && edges[2].startsWith('100%'), String(edges));
    if (!top || top === 450) await checkBand(page);
    if (!top) {
      assert.equal(await style('#results', 'filter'), 'none');
      continue;
    }
    assert.match(await style('#results', 'filter'), /url/);
    const error = await page.evaluate(() => {
      const mask = document.querySelector('[result="headerMask"]');
      const layer = document.querySelector('#results');
      const bottom = document.querySelector('[data-sticky]').getBoundingClientRect().bottom;
      return bottom - layer.getBoundingClientRect().top -
        (+mask.getAttribute('y') + +mask.getAttribute('height')) * layer.currentCSSZoom;
    });
    assert.ok(Math.abs(error) < 1, 'blur must stop at the last control ' + [height,top,scale,error]);
    if (top === 450) {
      await checkGutters(page);
      const png = await page.screenshot({ clip: { x: 150, y: 0, width: 2, height: 340 } });
      const [behind, below] = await page.evaluate(async data => {
        const img = new Image();
        img.src = data;
        await img.decode();
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.canvas.height = img.height;
        ctx.drawImage(img, 0, 0);
        const contrast = y => {
          const pixels = ctx.getImageData(0, y, 1, 30).data.filter((_, i) => i % 4 === 0);
          return Math.max(...pixels) - Math.min(...pixels);
        };
        const top = ctx.getImageData(0, 0, 1, 60).data.filter((_, i) => i % 4 === 0);
        if (Math.max(...top) - Math.min(...top) > 20)
          throw Error('visible gap above blurred results');
        return [contrast(60), contrast(265)];
      }, 'data:image/png;base64,' + png.toString('base64'));
      assert.ok(behind < 20 && below > 230, `stripe contrast behind/below: ${behind}/${below}`);
    }
  }
  await page.evaluate(() => document.querySelector('#scroll').scrollTop = 300);
  await page.waitForSelector('[data-aero-direct-header-blur]', { state: 'attached' });
  // A standalone document preview needs its own drawing and input surface.
  await page.locator('#results').evaluate(el =>
    el.insertAdjacentHTML('afterbegin','<div data-page-preview-content><canvas></canvas></div>'));
  await page.waitForSelector('[data-aero-direct-header-blur]', {state:'detached'});
  assert.equal(await style('#results','filter'), 'none');
  await page.locator('[data-page-preview-content]').evaluate(el => el.remove());
  await page.waitForSelector('[data-aero-direct-header-blur]', {state:'attached'});
  await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  assert.equal(await style('#results', 'filter'), 'none');
  assert.equal(await alpha('#preview'), 255);
  assert.equal(await page.locator('[data-aero-direct-header-blur]').count(), 0);
  assert.equal(await page.locator('[data-aero-page-band]').count(), 0);
  assert.equal(await page.locator('[data-aero-space-outer-clip]').count(), 0);
  // A page with the same sticky layout but no catalog search keeps its fill.
  await page.locator('[data-sticky]').evaluate(el => el.removeAttribute('data-expand-search'));
  await apply();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await alpha('#preview'), 89);
  assert.equal(await page.locator('[data-aero-space-sticky-header]').count(), 0);
  assert.equal(await page.locator('[data-sticky]').evaluate(el => getComputedStyle(el, '::before').backgroundColor),
    dark ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)');
  await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    for (const dark of [false, true]) for (const opaque of [false, true]) {
      await check(page, dark, opaque ? 1.25 : 1, opaque, 'page-grid');
      // Finances and Health use the same inline header without a catalog grid.
      await check(page, dark, opaque ? 1.25 : 1, opaque, null);
    }
    await check(page, false, 1, false, 'skills-grid');
    console.log('PASS catalog overlap, resize, zoom, Appearance dropdowns and cleanup');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
