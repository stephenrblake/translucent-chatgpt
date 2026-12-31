const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const { js } = require('./mod-source.cjs');

async function check(page, theme, zoom) {
  const chat = `<div class="thread-scroll-container"><div><div data-thread-user-message-navigation-content>
      <div data-user-message-bubble>Message</div><div data-markdown-text-style>Reply</div>
    </div></div></div><div data-thread-scroll-footer><div data-composer-body>Composer</div></div>`;
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron" data-theme="${theme}" class="${theme}">
    <style>
      :root {color-scheme:${theme}; --color-surface:Canvas}
      body {margin:0;zoom:${zoom}}
      #root {position:relative;isolation:isolate;width:640px;height:250px}
      [data-app-shell-surface-backing] {position:absolute;inset:0;pointer-events:none}
      [data-app-shell-surface-backing]::before, [data-app-shell-surface-backing]::after {
        content:"";position:absolute;inset:0;border-radius:inherit
      }
      [data-app-shell-surface-backing]::before {z-index:-1;background:var(--color-surface)}
      [data-app-shell-surface-backing]::after {z-index:45;outline:1px solid CanvasText}
      main {position:relative;display:flex}
      main > *, #tabs {width:320px;height:250px}
      #tabs {background:var(--app-shell-panel-background,var(--color-surface))}
      .thread-scroll-container {height:120px;overflow:auto}
      [data-user-message-bubble], [data-composer-body] {background:Canvas}
      [aria-hidden=true] {display:none}
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <div data-app-shell-surface-backing></div>
      <main data-app-shell-main-surface>
        <div data-app-shell-main-pane>${chat}</div>
        <aside data-app-shell-focus-area="right-panel"><div data-app-shell-tabs><div id="tabs">
          <div data-app-shell-tab-panel-controller="right" role="tabpanel" data-tab-id="sidechat:work:test">
            <div data-app-shell-pane-content-viewport>${chat}</div>
          </div>
          <div data-app-shell-tab-panel-controller="right" role="tabpanel" data-tab-id="browser:test" inert aria-hidden="true">Browser</div>
        </div></div></aside>
      </main>
    </div>`);
  const native = await page.locator('#tabs').evaluate(el => getComputedStyle(el).backgroundColor);
  const backing = page.locator('[data-app-shell-surface-backing]');
  const fill = () => backing.evaluate(el => getComputedStyle(el, '::before').backgroundColor);
  assert.equal(await fill(), native);
  for (const [mode, edge, body] of [['balanced',10,50], ['low',30,92], ['full',0,0],
    ['custom',17,68], ['custom',61,68], ['custom',75,25], ['custom',0,100]]) {
    await page.evaluate(({js, mode, edge, body}) => {
      const apply = new Function('aeroSettings', 'windowSignature', 'location', js);
      const settings = [mode, edge, body, true,true,true,true,true,false,true,true];
      apply(settings, settings.join('/'), {origin:'app://-',pathname:'/index.html'});
    }, {js, mode, edge, body});
    const result = await page.evaluate(() => {
      const tabs = document.querySelector('#tabs');
      const color = () => getComputedStyle(tabs).backgroundColor;
      const chat = tabs.firstElementChild, other = tabs.lastElementChild;
      const active = color();
      const styles = [...document.querySelectorAll('main > *')].map(pane =>
        ['[data-user-message-bubble]', '[data-markdown-text-style]', '[data-composer-body]'].map(q => {
          const s = getComputedStyle(pane.querySelector(q));
          return [s.backgroundColor, s.fontSize, s.lineHeight, s.borderRadius];
        }));
      chat.inert = true;
      chat.setAttribute('aria-hidden','true');
      other.inert = false;
      other.removeAttribute('aria-hidden');
      const browser = color();
      other.inert = true;
      other.setAttribute('aria-hidden','true');
      chat.inert = false;
      chat.removeAttribute('aria-hidden');
      return {active, browser, restored:color(), styles};
    });
    assert.equal(result.active, 'rgba(0, 0, 0, 0)', mode);
    assert.equal(result.browser, native);
    assert.equal(result.restored, result.active);
    assert.deepEqual(result.styles[0], result.styles[1]);
    const bytes = await page.screenshot({omitBackground:true});
    const alpha = await page.evaluate(async ({src,zoom}) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      return [100,420].map(x => ctx.getImageData(x*zoom,200*zoom,1,1).data[3]);
    }, {src:'data:image/png;base64,' + bytes.toString('base64'),zoom});
    assert.equal(alpha[0], alpha[1], mode);
    assert(Math.abs(alpha[0] - body * 2.55) <= 2, mode + ' alpha ' + alpha);
    assert.equal(await backing.evaluate(el => getComputedStyle(el, '::after').outlineStyle), 'solid');
  }
  const settle = () => page.evaluate(async () => {
    for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
  });
  for (const opaque of [false, true]) {
    await page.evaluate(({ js, opaque }) => {
      const apply = new Function('aeroSettings', 'windowSignature', 'location', js);
      const settings = ['balanced',10,50,true,true,true,true,true,opaque,true,true];
      apply(settings, settings.join('/'), {origin:'app://-',pathname:'/index.html'});
      for (const el of document.querySelectorAll('.thread-scroll-container > div')) {
        el.style.cssText = 'height:500px;background:repeating-linear-gradient(90deg,black 0 4px,white 4px 8px)';
      }
      document.querySelector('[data-app-shell-pane-content-viewport]').insertAdjacentHTML('beforeend',
        '<div data-thread-floating-chat-actions><div data-control-group data-menu-overlay-surface ' +
        'style="position:absolute;right:0;top:0"><button id="trigger" aria-haspopup="menu">...</button></div></div>');
      document.body.insertAdjacentHTML('beforeend', `
        <div data-radix-popper-content-wrapper><div id="popup" data-state="open"
          role="menu" data-radix-menu-content aria-labelledby="trigger"
          style="position:fixed;left:380px;top:40px;width:220px;height:80px;border-radius:12px">
          <div role="menuitem">Rename</div></div></div>`);
    }, {js, opaque});
    await settle();
    assert.equal(await page.locator('#popup[data-aero-local-blur]').count(), Number(!opaque));
    assert.equal(await page.locator('#aero-local-menu-blur').count(), Number(!opaque));
    for (const x of [380, 210, 40]) {
      await page.locator('#popup').evaluate((el, x) => el.style.left = x + 'px', x);
      await settle();
      const bytes = await page.screenshot();
      const contrast = await page.evaluate(async ({src, zoom, x}) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        return [110, 270, 370, 480].map(left => {
          const pixels = ctx.getImageData(left * zoom, 88 * zoom, 18, 1).data.filter((_, i) => i % 4 === 0);
          return [left > x && left < x + 220, Math.max(...pixels) - Math.min(...pixels)];
        });
      }, {src:'data:image/png;base64,' + bytes.toString('base64'), zoom, x});
      for (const [covered, delta] of contrast)
        assert(covered ? delta < 25 : delta > 160, JSON.stringify({x, zoom, opaque, contrast}));
    }
    await page.evaluate(() => {
      document.querySelector('#popup').parentElement.remove();
      document.querySelector('[data-thread-floating-chat-actions]').remove();
    });
    await settle();
    assert.equal(await page.locator('#aero-local-menu-blur').count(), 0);
    if (!opaque) {
      // A detached dropdown does not need a trigger. A prefiltered frame
      // still needs the old fallback to just the intersecting transcript.
      await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
        '<div id="unlinked" role="menu" data-radix-menu-content data-state="open" ' +
        'style="position:fixed;left:380px;top:40px;width:220px;height:50px"></div>'));
      await settle();
      const filtered = () => page.locator('.thread-scroll-container').evaluateAll(
        layers => layers.map(el => getComputedStyle(el).filter !== 'none'));
      assert.equal(await page.locator('#unlinked[data-aero-local-blur]').count(),1);
      assert.deepEqual(await filtered(), [false, false]);
      await page.locator('#unlinked').evaluate(el => {
        document.querySelector('#root').style.setProperty('filter','contrast(1.1)','important');
        el.setAttribute('data-state','closed');
      });
      await settle();
      await page.locator('#unlinked').evaluate(el=>el.setAttribute('data-state','open'));
      await settle();
      assert.equal(await page.locator('#unlinked[data-aero-local-blur]').count(),0);
      assert.deepEqual(await filtered(), [false, true]);
      await page.locator('#unlinked').evaluate(el => el.remove());
      await settle();
      assert.deepEqual(await filtered(), [false, false]);
      assert.deepEqual(await page.locator('#root').evaluate(el => {
        const result = [el.style.filter, el.style.getPropertyPriority('filter')];
        el.style.removeProperty('filter');
        return result;
      }), ['contrast(1.1)','important']);
    }
  }
  await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  assert.equal(await page.locator('#tabs').evaluate(el => getComputedStyle(el).backgroundColor), native);
  assert.equal(await fill(), native);
}

(async () => {
  const browser = await chromium.launch({channel:'msedge'});
  try {
    for (const [theme, zoom] of [['light',1],['dark',1.25]]) {
      const page = await browser.newPage();
      await check(page,theme,zoom);
      await page.close();
    }
    console.log('PASS side chat styles, pixel opacity, menu blur, tab switching and teardown');
  } finally {
    await browser.close();
  }
})();
