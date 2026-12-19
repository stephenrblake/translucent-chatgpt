const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const source = fs.readFileSync(path.join(__dirname, '..', 'translucent-chatgpt.wh.cpp'), 'utf8');
const js = source.split('R"JS(')[1].split(')JS"')[0];

async function check(page, zoom, dark) {
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron" class="${dark ? 'dark' : 'light'}">
    <style>
      body { margin:0; zoom:${zoom}; color-scheme:${dark ? 'dark' : 'light'} }
      #root { position:relative; margin:35px 0 0 200px; width:752px; height:600px }
      [data-app-shell-surface-backing], [data-app-shell-main-surface] { position:absolute; inset:0 }
      [data-app-shell-main-surface] { display:flex; border:1px solid transparent }
      #split { display:flex; flex:1; padding-top:46px; overflow:hidden }
      #primary { display:flex; flex:1; min-width:0; flex-direction:column }
      .messaging-root { flex:1; min-width:0 }
      .workspace, .thread-pane, .conversation-viewport, .messages-scroll { height:100% }
      .messages-scroll { overflow:auto }
      header { position:absolute; left:0; top:0; height:46px; width:100% }
      header::after { content:''; position:absolute; inset:auto 0 0; border-bottom:1px solid black }
      [data-app-shell-header-divider] { position:absolute; inset:auto 0 0; border-top:1px solid black }
      #avatar { height:72px }
      aside { width:430px }
      [data-browser-sidebar-toolbar] { display:flex; height:32px; align-items:center }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <div data-app-shell-surface-backing></div>
      <div data-app-shell-main-surface>
        <header data-app-shell-titlebar>
          <div data-app-shell-header-divider="workspace"></div>
          <div data-app-shell-header-divider="content"></div>
        </header>
        <div id="split"><div id="primary"><div class="messaging-root messaging-embedded"><div class="workspace">
          <main class="thread-pane">
            <div id="avatar" class="group/orbit-profile"><button data-orbit-profile-trigger>Sam</button></div>
            <div class="conversation-viewport"><div class="messages-scroll">
              <div class="message-list" style="height:1800px">Messages</div>
            </div></div>
          </main>
        </div></div></div>
        <aside data-app-shell-focus-area="right-panel"><div data-browser-sidebar-toolbar>Address</div></aside>
        </div>
      </div>
    </div>`);
  await page.evaluate(js => {
    const install = new Function('aeroSettings', 'windowSignature', 'location', js);
    window.apply = on => install(['balanced',10,50,true,true,true,true,true,false,on,true],
      'dot/' + on, {origin:'app://-', pathname:'/index.html'});
    window.apply(true);
  }, js);
  for (const width of [430, 0, 180, 430]) {
    const result = await page.evaluate(async ({ width, zoom }) => {
      const side = document.querySelector('aside');
      side.style.width = width + 'px';
      const scroll = document.querySelector('.messages-scroll');
      scroll.scrollTop = 240;
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const chat = rect('.conversation-viewport');
      const avatar = rect('#avatar');
      const header = rect('[data-aero-conversation-header]');
      const fade = parseFloat(scroll.style.getPropertyValue('--aero-scrollbar-start'));
      const toolbar = document.querySelector('header');
      const clip = getComputedStyle(toolbar, '::after').clipPath;
      const divider = document.querySelector('[data-app-shell-header-divider="workspace"]');
      if (getComputedStyle(divider).clipPath !== clip) throw Error('Mismatched dividers');
      const start = parseFloat(clip.split(' ').at(-1));
      return [start * zoom - chat.width,
        rect('[data-browser-sidebar-toolbar]').top - rect('header').bottom,
        chat.top - rect('header').top,
        avatar.left + avatar.width / 2 - (chat.left + chat.width / 2),
        header.left - chat.left, header.right - chat.right,
        fade * (scroll.currentCSSZoom || 1) - (header.bottom - chat.top),
        avatar.top + avatar.height / 2 - (header.top + header.height / 2)];
    }, { width, zoom });
    assert(result.every(delta => Math.abs(delta) < 2), JSON.stringify({width, zoom, result}));
  }
  const divider = type => page.locator('[data-app-shell-header-divider="' + type + '"]')
    .evaluate(el => getComputedStyle(el).borderTopColor);
  assert.equal(await divider('workspace'), 'rgb(0, 0, 0)');
  assert.equal(await divider('content'), 'rgb(0, 0, 0)');
  const addressBar = page.locator('[data-browser-sidebar-toolbar]');
  const before = await addressBar.boundingBox();
  await page.evaluate(() => window.apply(false));
  assert.deepEqual(await addressBar.boundingBox(), before);
  assert.equal(await page.locator('header').evaluate(el =>
    getComputedStyle(el, '::after').clipPath), 'none');
  assert.equal(await divider('workspace'), 'rgb(0, 0, 0)');
  assert.equal(await page.locator('[data-aero-conversation-header], #avatar[popover]').count(), 0);
  await page.evaluate(() => {
    window.apply(true);
    document.dispatchEvent(new Event('windhawk-untinted-aero-release'));
  });
  assert.deepEqual(await addressBar.boundingBox(), before);
  assert.equal(await page.locator('[data-aero-dot-viewport-host]').count(), 0);
  assert.equal(await page.locator('[data-aero-conversation-header], #avatar[popover]').count(), 0);
}

(async () => {
  const browser = await chromium.launch({channel:'msedge'});
  try {
    for (const [zoom, dark] of [[1, false], [1.25, true]]) {
      const page = await browser.newPage();
      await check(page, zoom, dark);
      await page.close();
    }
    console.log('PASS Dot header with right panel open, resized, closed, disabled and unloaded');
  } finally {
    await browser.close();
  }
})();
