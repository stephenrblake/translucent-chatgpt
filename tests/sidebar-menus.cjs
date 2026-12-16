// Run with Node.js, Playwright and Microsoft Edge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const file = path.join(__dirname, '..', 'translucent-chatgpt.wh.cpp');
const js = fs.readFileSync(file, 'utf8').split('R"JS(')[1].split(')JS"')[0];

async function check(page, opaque) {
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron">
    <style>
      body { margin:0; background:#adf; --color-surface:white }
      #root { display:flex }
      aside { width:210px }
      main { flex:1 }
      .thread-scroll-container { height:580px; overflow:auto }
      #text { font:900 32px/42px Arial }
      [role=menu], #pop, #card { position:fixed; inset:80px auto auto 170px; margin:0;
        width:280px; height:250px; border-radius:14px; background:white }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <aside class="app-shell-left-panel">
        <button id="recent" aria-haspopup="menu">Recent</button>
        <button id="project" data-sidebar-project-mode="codex">Project</button>
      </aside>
      <main data-app-shell-main-surface>
        <button id="other">Other</button>
        <div class="thread-scroll-container"><div><div class="transcriptContent-test">
          <div data-message-id="1" id="text"></div>
        </div></div></div>
      </main>
    </div>`);
  await page.evaluate(({ js, opaque }) => {
    document.querySelector('#text').textContent = 'CHAT TEXT '.repeat(150);
    const install = new Function('aeroSettings', 'windowSignature', 'location', js);
    install(['balanced',60,60,true,true,true,true,true,opaque,true,true],
      'test', { origin: 'app://-', pathname: '/index.html' });
  }, { js, opaque });
  const settle = () => page.evaluate(async () => {
    for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
  });
  await settle();
  const shields = page.locator('feImage[result=shield]');
  for (const kind of ['recent', 'right', 'project', 'overflow', 'existing', 'card', 'other']) {
    await page.evaluate(kind => {
      const menu = document.createElement('div');
      menu.id = 'pop';
      menu.dataset.state = 'open';
      if (kind === 'card') {
        menu.id = 'card';
        menu.className = '[--native-hover-card-width:21rem]';
        menu.popover = 'manual';
        menu.setAttribute('role', 'dialog');
        document.querySelector('aside').append(menu);
        menu.showPopover();
        return;
      }
      menu.setAttribute('role', 'menu');
      menu.setAttribute('data-radix-menu-content', '');
      if (kind === 'overflow' || kind === 'existing') {
        menu.className = 'slide-from-left-2';
        menu.setAttribute('role', 'dialog');
        menu.setAttribute('aria-labelledby', 'recent');
        if (kind === 'existing') menu.setAttribute('data-menu-overlay-surface', '');
      } else if (kind === 'right') {
        document.querySelector('#recent').dispatchEvent(new MouseEvent('contextmenu', { bubbles:true }));
      } else {
        if (kind === 'recent') menu.className = 'slide-from-left-2';
        menu.setAttribute('aria-labelledby', kind);
      }
      menu.innerHTML = '<div role="menuitem">Action</div>';
      document.body.append(menu);
    }, kind);
    await settle();
    // The hover card is informational. Only action menus follow the opaque switch.
    const glass = kind === 'card' || (!opaque && kind !== 'other');
    assert.equal(await shields.count() > 0, glass, kind);
    const surface = page.locator('#pop,#card');
    const blur = await surface.evaluate(el => getComputedStyle(el).backdropFilter);
    if (glass) assert.equal(blur, 'blur(10px)', kind);
    else if (opaque) {
      assert.equal(blur, 'none', kind);
      const alpha = await surface.evaluate(el => {
        const context = document.createElement('canvas').getContext('2d');
        context.fillStyle = getComputedStyle(el).backgroundColor;
        context.fillRect(0, 0, 1, 1);
        return context.getImageData(0, 0, 1, 1).data[3];
      });
      assert.equal(alpha, 255, kind);
    }
    if (kind === 'recent') {
      await surface.evaluate(menu => {
        menu.querySelector('[role=menuitem]').setAttribute('aria-controls', 'child');
        document.body.insertAdjacentHTML('beforeend',
          '<div role="menu" id="child" data-state="open" style="left:450px">Submenu</div>');
      });
      await settle();
    }
    if (kind !== 'other') {
      const snap = () => page.screenshot({ clip: {
        x:260, y:130, width:kind === 'recent' ? 410 : 140, height:120,
      } });
      const visible = await snap();
      await page.locator('#text').evaluate(el => el.style.visibility = 'hidden');
      await settle();
      assert(visible.equals(await snap()), 'Text leaked through ' + kind);
    }
    await page.evaluate(() => {
      document.querySelector('#text').style.visibility = '';
      document.querySelector('#child')?.remove();
      document.querySelector('#pop,#card').remove();
    });
    await settle();
    assert.equal(await shields.count(), 0, 'Stale mask after ' + kind);
  }
}

(async () => {
  const browser = await chromium.launch({ channel:'msedge' });
  try {
    for (const opaque of [false, true]) {
      const page = await browser.newPage({ viewport:{ width:850, height:600 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await check(page, opaque);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS sidebar menus, submenu, hover card, unrelated menu and opaque mode');
  } finally {
    await browser.close();
  }
})();
