// Recreate the docked navigation, embedded detail panel and shadow diff host.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { js } = require('./mod-source.cjs');

async function check(page, dark, highContrast) {
  const theme = dark ? 'dark' : 'light';
  await page.emulateMedia({ colorScheme:theme, contrast:highContrast ? 'more' : 'no-preference' });
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron" data-theme="${theme}">
    <style>
      :root { --color-surface:${dark ? '#181818' : '#fff'}; color-scheme:${theme} }
      body { margin:0; zoom:${dark ? 1.25 : 1} }
      #root { width:760px;height:440px;position:relative;isolation:isolate }
      [data-app-shell-surface-backing] { position:absolute;inset:0;pointer-events:none }
      main { position:relative;display:flex;height:100% }
      .bg-surface,.bg-surface-elevated,.bg-surface-tertiary,[class~="electron:bg-surface"],#tabs {
        background:var(--color-surface)
      }
      .bg-transparent { background:transparent }
      .bg-info-surface { background:skyblue }
      aside { width:210px }
      [data-app-shell-tabs] { flex:1 }
      #tabs,#tabs > *,#panel,#panel > div,[role=tabpanel],#editor { height:100% }
      [role=tabpanel] { overflow:auto }
      [role=tabpanel][aria-hidden=true] { display:none }
      aside.isolate { position:relative;isolation:isolate;min-height:30px }
      aside.isolate > [aria-hidden=true] { position:absolute;inset:0;z-index:-1 }
      [aria-current] { background:rgb(96 145 210 / .3) }
      diffs-container { display:block }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <div data-app-shell-surface-backing></div>
      <main data-app-shell-main-surface>
        <aside id="pr" data-plugin-contextual-sidebar data-sidebar-collapsed="false" class="bg-surface">
          <div data-plugin-contextual-navigation data-sidebar-navigation-root>
            <button aria-current="page">PR</button>
          </div>
        </aside>
        <div data-app-shell-tabs><div id="tabs">
          <div data-app-shell-tab-panel-controller="right" role="tabpanel" data-tab-id="code-review:sample">
            <div id="panel" role="presentation" class="@container/app-shell-detail-panel bg-surface">
              <div class="flex flex-col flex-1">
                <div role="tabpanel" id="summary" class="@container-size/pr-page overflow-y-auto">
                  <div data-pull-request-page-heading>Overview</div>
                  <div class="bg-surface" id="card">Comment</div>
                  <aside class="relative isolate bg-surface border rounded-3xl" id="demo">
                    <div aria-hidden="true" class="absolute inset-0 -z-10 bg-surface-elevated"></div>
                    <button style="background:tomato">Action</button>
                  </aside>
                  <aside class="isolate bg-surface" id="info">
                    <div aria-hidden="true" class="absolute inset-0 -z-10 bg-info-surface"></div>
                  </aside>
                </div>
                <div role="tabpanel" id="changes" data-pull-request-changes hidden>
                  <div id="editor" class="relative flex h-full flex-1 electron:bg-surface">
                    <div data-editor-search-surface>
                      <diffs-container id="code"></diffs-container>
                      <diffs-container id="search" data-search-panel-overlay></diffs-container>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div data-app-shell-tab-panel-controller data-tab-id="browser:test" hidden></div>
        </div></div>
      </main>
    </div>
    <div role="dialog" class="bg-surface" id="drawer"><div data-plugin-contextual-navigation></div></div>
    <main data-app-shell-main-surface>
      <aside id="sibling" class="isolate bg-surface">
        <div aria-hidden="true" class="absolute inset-0 -z-10 bg-surface-tertiary"></div>
      </aside>
      <aside id="plain" class="isolate bg-surface">
        <div aria-hidden="true" class="absolute inset-0 -z-10 bg-transparent"></div>
      </aside>
      <aside id="interactive" class="isolate bg-surface">
        <button class="absolute inset-0 -z-10 bg-surface-elevated">Action</button>
      </aside>
    </main>
    <div id="other" class="@container/app-shell-detail-panel bg-surface"><div class="flex">
      <div role="tabpanel">Unrelated</div></div></div>
    <div class="h-full flex-1 electron:bg-surface" id="outside"><diffs-container></diffs-container></div>`);
  await page.evaluate(() => {
    for (const host of document.querySelectorAll('diffs-container'))
      host.attachShadow({mode:'open'}).innerHTML = `
        <style>
          [data-diff] { background:var(--color-surface) !important; --diffs-bg:var(--color-surface) }
          [data-line-type=change-addition] { background:light-dark(#dafbe1,#16372b) }
          [data-line-type=change-deletion] { background:light-dark(#ffebe9,#49242a) }
          [data-selected-line] { background:Highlight;color:HighlightText }
          code { color:light-dark(#6639ba,#d2a8ff);font:14px/20px monospace }
        </style>
        <div data-diff><code>const value = 1</code>
          <div data-line-type="change-addition">+ change</div>
          <div data-line-type="change-deletion">- change</div>
          <div data-selected-line>Selection</div>
        </div>`;
  });
  const styles = () => page.evaluate(() => {
    const q = s => document.querySelector(s);
    const ctx = document.createElement('canvas').getContext('2d');
    const alpha = el => {
      ctx.clearRect(0,0,1,1);
      ctx.fillStyle = getComputedStyle(el).backgroundColor;
      ctx.fillRect(0,0,1,1);
      return ctx.getImageData(0,0,1,1).data[3];
    };
    const code = q('#code').shadowRoot;
    return {
      underlay:['#pr','#tabs','#panel','#summary','#changes','#editor'].map(s => alpha(q(s))),
      paper:alpha(code.querySelector('[data-diff]')),
      notices:['#demo','#demo > div','#sibling','#sibling > div','#plain','#plain > div'].map(s=>alpha(q(s))),
      neighbors:['#info','#info > div','#demo button','#interactive','#interactive button']
        .map(s=>getComputedStyle(q(s)).backgroundColor),
      opaque:['#other','#card','#drawer','#outside','#outside diffs-container','#search']
        .map(s => q(s)).map(el => alpha(el.shadowRoot?.querySelector('[data-diff]') ?? el)),
      detail:[q('[aria-current]'), ...code.querySelectorAll('[data-diff] > *')].map(el => {
        const css = getComputedStyle(el);
        return [css.color,css.backgroundColor,css.font,css.lineHeight];
      }),
    };
  });
  const stock = await styles();
  assert.deepEqual(stock.underlay,[255,255,255,0,0,255]);
  assert.equal(stock.paper,255);
  assert.deepEqual(stock.notices,[255,255,255,255,255,0]);
  await page.evaluate(js => {
    const opts = ['balanced',10,50,false,false,false,false,false,false,true,true];
    new Function('aeroSettings','windowSignature','location',js)(
      opts, opts.join('/'), {origin:'app://-',pathname:'/index.html'});
  }, js);
  for (const diff of [false,true]) {
    await page.evaluate(diff => {
      document.querySelector('#summary').hidden = diff;
      document.querySelector('#changes').hidden = !diff;
    }, diff);
    const result = await styles();
    assert.deepEqual(result.underlay,[0,0,0,0,0,0]);
    assert.deepEqual(result.opaque,[255,255,255,255,255,255]);
    assert.deepEqual(result.detail,stock.detail);
    assert.deepEqual(result.neighbors,stock.neighbors);
    assert.deepEqual(result.notices,highContrast ? stock.notices : [89,0,89,0,51,0]);
    assert.equal(result.paper,highContrast ? 255 : 153);
  }
  await page.locator('#tabs').evaluate(el => {
    el.firstElementChild.inert = true;
    el.firstElementChild.setAttribute('aria-hidden','true');
    el.lastElementChild.hidden = false;
  });
  assert.equal((await styles()).underlay[1],255);
  await page.locator('#tabs').evaluate(el => {
    el.firstElementChild.inert = false;
    el.firstElementChild.removeAttribute('aria-hidden');
    el.lastElementChild.hidden = true;
  });
  await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  assert.deepEqual(await styles(),stock);
}

// A floating chat can be portaled to the body, outside the tab stack and
// even outside the frame. A sibling chat can prevent generic sibling discovery.
async function checkOverlay(page, dark, docked, embedded, opaque) {
  const zoom = dark ? 1.25 : 1;
  const theme = dark ? 'dark' : 'light';
  const owner = embedded ? '' : docked ? 'data-right-panel-composer-overlay-content' : 'data-quick-chat-host';
  const tab = docked ? 'new-surface' : 'code-review:sample';
  await page.emulateMedia({ colorScheme:theme, contrast:'no-preference' });
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron" data-theme="${theme}">
    <style>
      :root { color-scheme:${theme};--color-surface:Canvas;--color-surface-elevated:Canvas }
      body { margin:0;zoom:${zoom} }
      #root,main { position:relative;height:520px;width:780px }
      .thread-scroll-container { width:220px;height:520px }
      [data-app-shell-tabs],#mount { position:absolute;top:0;left:220px;width:560px;height:520px }
      [role=tabpanel],[data-app-shell-pane-content-viewport] { position:absolute;inset:0 }
      #page { overflow-y:auto }
      #paint { height:1500px;background:repeating-linear-gradient(90deg,black 0 5px,white 5px 10px) }
      #mount { position:fixed;pointer-events:none }
      /* The app leaves a zero-radius filter on the animated portal. */
      #mount > div { position:absolute;inset:0;filter:blur(0px) }
      #frame { position:absolute;bottom:12px;left:70px;width:420px;height:80px;pointer-events:auto }
      #frame .bg-surface-elevated-secondary, [data-composer-body] {
        height:80px;border-radius:24px;background:color-mix(in srgb,Canvas 25%,transparent)
      }
      .bg-surface-elevated-secondary { position:absolute;inset:0 }
      [data-floating-chat-surface] { position:relative }
      #notice { position:absolute;bottom:100%;margin-bottom:12px;width:100%;height:92px;
        border-radius:24px;background:color-mix(in srgb,Canvas 90%,transparent) }
      button { background:tomato }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <main data-app-shell-main-surface>
        <div class="thread-scroll-container"><div><div data-thread-user-message-navigation-content>
          Adjacent chat
        </div></div></div>
        <aside data-app-shell-focus-area="right-panel">
          <div data-app-shell-tabs><div>
            <div role="tabpanel" inert aria-hidden="true" data-app-shell-tab-panel-controller="right"
                data-tab-id="previous" id="cached"><div data-app-shell-pane-content-viewport></div></div>
            <div role="tabpanel" ${embedded ? '' : 'data-app-shell-tab-panel-controller="right"'} data-tab-id="${tab}" id="active">
              ${docked || embedded ? '' : '<div data-app-shell-pane-content-viewport>'}
              <div ${embedded ? 'class="@container/app-shell-detail-panel" role="presentation"' : ''}
                  id="detail" style="height:100%"><div class="flex">
                <div role="tabpanel" id="page" class="overflow-y-auto ${docked ? '' : '@container-size/pr-page'}">
                  <div id="paint"></div>
                </div>
              </div></div>
              ${docked || embedded ? '' : '</div>'}
            </div>
          </div></div>
        </aside>
      </main>
    </div>
    <div class="fixed" id="mount"><div ${owner}>
      <section id="frame" role="region" ${docked || embedded ? '' : 'data-pip-obstacle="quick-chat"'}>
        ${docked ? '' : '<div class="floatingSurface-other bg-surface-elevated-secondary" aria-hidden="true"></div>'}
        <div><aside id="notice" role="status" aria-live="polite" class="surface-next">
          <button>Action</button></aside></div>
        <div data-floating-chat-surface><div class="floatingComposerInset-next mt-auto shrink-0">
          <div data-right-panel-composer-overlay-content>
          <div data-codex-composer-root><div data-composer-surface-variant="default">
            <div data-composer-body><button>Compose</button></div>
          </div></div>
        </div></div></div>
      </section>
    </div></div>`);
  const settle = () => page.evaluate(async () => {
    for(let i=0;i<5;i++) await new Promise(requestAnimationFrame);
  });
  const sample = async (label) => {
    await settle();
    const bytes = await page.screenshot();
    const result = await page.evaluate(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width=image.width;
      canvas.height=image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      const q = s => document.querySelector(s);
      const range = (x,y) => {
        const row = ctx.getImageData(x,y,32,1).data.filter((_,i) => i%4===0);
        return Math.max(...row)-Math.min(...row);
      };
      const box = q('#frame').getBoundingClientRect();
      const note = q('#notice')?.getBoundingClientRect();
      const title = q('#frame header')?.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const left = q('#page').getBoundingClientRect().left;
      return {
        composer:range(x,box.top+box.height/2),
        title:title && range(x,title.top+title.height/2),
        messages:title && range(title.left+30,box.top+box.height/2),
        notice:note && range(x,note.top+note.height/2),
        side:range(left+8,box.top+box.height/2),
        above:range(x,(note ?? box).top-18),
        filter:[...document.querySelectorAll('#active, #active [data-app-shell-pane-content-viewport], #detail, #page')]
          .filter(el=>getComputedStyle(el).filter.includes('aero-transcript')).length,
      };
    }, 'data:image/png;base64,' + bytes.toString('base64'));
    assert(result.composer<10 && (result.notice ?? 0)<10 && result.side>200 && result.above>200 &&
      (result.title ?? 0)<10 && (result.messages ?? 255)>200 &&
      result.filter===1, `${label} zoom ${zoom} ${tab} ${JSON.stringify(result)}`);
    assert.equal(await page.locator('#cached[style*="filter"],#cached [style*="filter"],.thread-scroll-container[style*="filter"]').count(),0);
  };
  await page.evaluate(({js,opaque})=>{
    const options = ['balanced',10,50,true,true,true,true,true,opaque,true,true,true];
    new Function('aeroSettings','windowSignature','location',js)(
      options,options.join('/'),{origin:'app://-',pathname:'/index.html'});
  },{js,opaque});
  await sample('open');
  assert.equal(await page.locator('#frame[data-aero-floating-frame]').count(),1);
  assert.equal(await page.locator('#notice[data-aero-stationary-glass]').count(),1);
  const fill = selector => page.locator(selector).evaluate(el => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = getComputedStyle(el).backgroundColor;
    ctx.fillRect(0,0,1,1);
    return ctx.getImageData(0,0,1,1).data[3];
  });
  const plate = docked ? '[data-composer-body]' : '#frame .bg-surface-elevated-secondary';
  assert.equal(await fill('#notice'),153);
  assert((await fill(plate)) < 128,'The fallback must release when paired');
  assert.equal(await fill('.floatingComposerInset-next'),0);
  await page.locator('#notice button').click({trial:true});
  if (!docked) {
    // The floating chat's plate sits behind its own scroller, and in front
    // of the review. The scroller must not consume the plate's blur region.
    await page.locator('#frame').evaluate(el=>{
      el.style.height='260px';
      el.querySelector('.bg-surface-elevated-secondary').style.height='100%';
      el.querySelector('[data-floating-chat-surface]').insertAdjacentHTML('afterbegin',`
        <header class="floating-chat-header" style="height:46px"><button>Title</button></header>
        <div class="thread-scroll-container" style="height:134px;width:100%;overflow:auto">
          <div><div data-thread-user-message-navigation-content style="height:300px;width:100px;
            background:repeating-linear-gradient(90deg,black 0 5px,white 5px 10px)"></div></div>
        </div>`);
    });
    await sample('expanded');
    await page.locator('#frame .thread-scroll-container').evaluate(el=>el.scrollTop=70);
    await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend',`
      <div id="add-menu" data-radix-popper-content-wrapper style="position:fixed;left:320px;top:395px">
        <div role="menu" data-state="open" data-radix-menu-content style="width:320px;height:58px">
          <button role="menuitem">Add</button>
        </div>
      </div>`));
    await sample('expanded with menu');
    // Move the expanded chat inside the main pane. An inline menu can use
    // the whole pane. With app filters in place, only the chat owns the
    // overlap. Neither path should filter its messages a second time.
    const owners = async () => {
      await settle();
      return page.locator('main,#frame [data-floating-chat-surface],#frame .messaging-root,#frame .thread-scroll-container')
        .evaluateAll(els=>els.map(el=>getComputedStyle(el).filter.includes('aero-transcript')));
    };
    await page.evaluate(()=>{
      document.querySelector('main').append(document.querySelector('#mount'));
      document.querySelector('#root').append(document.querySelector('#add-menu'));
    });
    assert.deepEqual(await owners(),[!opaque,false,false]);
    await page.evaluate(()=>{
      for (const el of document.querySelectorAll('#root,main'))
        el.style.setProperty('filter','contrast(1.1)','important');
      document.body.append(document.querySelector('#add-menu'));
    });
    assert.deepEqual(await owners(),[false,!opaque,false]);
    assert.equal(await page.locator('#root,main').evaluateAll(els=>els.every(el=>
      el.style.filter==='contrast(1.1)' && el.style.getPropertyPriority('filter')==='important')),true);
    // A complete conversation pane can also sit inside the floating layer.
    await page.locator('#frame [data-floating-chat-surface]').evaluate(el=>{
      const pane = document.createElement('div');
      pane.className = 'messaging-root';
      pane.append(...el.children);
      el.append(pane);
    });
    assert.deepEqual(await owners(),[false,false,!opaque,false]);
    await page.locator('#frame').evaluate(el=>{
      const pane = el.querySelector('.messaging-root');
      pane.replaceWith(...pane.children);
      for (const node of document.querySelectorAll('#root,main')) node.style.removeProperty('filter');
      document.body.append(document.querySelector('#mount'));
      document.querySelector('#add-menu').remove();
      el.querySelector('.thread-scroll-container').remove();
      el.querySelector('header').remove();
      el.style.height='';
      el.querySelector('.bg-surface-elevated-secondary').style.height='';
    });
    await sample('compact again');
  }
  await page.locator('#page').evaluate(el=>el.scrollTop=650);
  await sample('scrolled');
  await page.evaluate(() => {
    const find = document.querySelectorAll.bind(document);
    window.lookups=0;
    document.querySelectorAll = selector => { window.lookups++; return find(selector); };
  });
  await page.locator('#frame').evaluate(el=>el.style.transform='translateY(-145px)');
  await settle();
  assert.equal(await page.evaluate(() => {
    delete document.querySelectorAll;
    return window.lookups;
  }),0,'Moving an overlay should only reposition its existing regions');
  await sample('moved');
  await page.locator('#mount').evaluate(el=>el.style.top='80px');
  await sample('portal repositioned');
  const switchTo = async active => {
    await page.evaluate(active => {
      for (const id of ['active','cached']) {
        const tab = document.getElementById(id);
        tab.inert = id !== active;
        tab.setAttribute('aria-hidden',String(tab.inert));
      }
    },active);
    await settle();
  };
  await switchTo('cached');
  assert.equal(await page.locator('#active[style*="filter"],#active [style*="filter"]').count(),0);
  assert.equal(await page.locator('#cached [style*="aero-transcript"]').count(),1);
  await switchTo('active');
  await sample('tab restored');
  if (embedded) {
    // A nonstandard detail view with no safe layer must remain readable.
    await page.locator('#detail').evaluate(el=>{
      el.className='';
      el.style.setProperty('filter','contrast(1.1)','important');
      el.firstElementChild.firstElementChild.className='';
      el.firstElementChild.firstElementChild.removeAttribute('role');
    });
    await settle();
    assert.equal(await page.locator('#detail').evaluate(el=>el.style.filter),'contrast(1.1)');
    assert.equal(await page.locator('#notice[data-aero-stationary-glass]').count(),0);
    assert.equal(await fill('#notice'),255);
    assert.equal(await fill(plate),255);
    assert.equal(await fill('.floatingComposerInset-next'),0);
    await page.locator('#detail').evaluate(el=>{
      el.style.removeProperty('filter');
      el.className='@container/app-shell-detail-panel';
      el.firstElementChild.firstElementChild.setAttribute('role','tabpanel');
    });
    await sample('detail restored');
    assert.equal(await fill('#notice'),153);
    assert((await fill(plate)) < 128);
  }
  await page.locator('#notice').evaluate(el=>el.remove());
  await sample('dismissed');
  assert.equal(await page.locator('feImage[result="shield"]').count(),0);
  await page.locator('#mount').evaluate(el=>el.hidden=true);
  await settle();
  assert.equal(await page.locator('#active[style*="filter"],#active [style*="filter"]').count(),0);
  await page.locator('#mount').evaluate(el=>el.hidden=false);
  await sample('reopened');
  await page.evaluate(()=>document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  assert.equal(await page.locator('[data-aero-stationary-glass],[data-aero-floating-frame],#active[style*="filter"],#active [style*="filter"]').count(),0);
}

// Both the navigation options and floating chat options use the same portaled
// dropdown. A filtered ancestor can prevent CSS backdrop-filter reaching the
// reviewer list. Disable CSS backdrop blur to test the actual SVG pixels.
async function checkMenus(page, dark, opaque) {
  const zoom = dark ? 1.25 : 1;
  const theme = dark ? 'dark' : 'light';
  await page.emulateMedia({colorScheme:theme,contrast:'no-preference'});
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron" data-theme="${theme}">
    <style>
      :root { color-scheme:${theme}; --color-surface:Canvas }
      body { margin:0;zoom:${zoom} }
      #root,main { position:relative;height:500px;width:800px }
      .thread-scroll-container { width:60px;height:500px }
      aside[data-plugin-contextual-sidebar],#pane { position:absolute;top:0;left:60px;width:220px;height:500px }
      #pane { left:280px;width:520px;background:CanvasText }
      #mount { position:fixed;left:280px;top:0;width:520px;height:500px;filter:blur(0px) }
      section { position:absolute;bottom:20px;left:10px;width:500px;height:100px }
      [data-floating-chat-surface] { position:relative;height:100% }
      #plate { position:absolute;inset:0;border-radius:20px;background:Canvas }
      #notice { position:absolute;bottom:125px;width:100%;height:60px }
      #heading,[data-composer-body] { height:50px }
      #heading { background-size:100% 30px;background-position:bottom;background-repeat:no-repeat }
      .stripes { background-image:repeating-linear-gradient(90deg,black 0 4px,white 4px 8px) }
      [data-radix-popper-content-wrapper] { position:fixed;left:90px;top:60px }
      [role=menu] { width:160px;height:180px;border-radius:16px;background:Canvas }
      [role=menuitemradio] { height:16px;width:60px;margin-left:8px }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <main data-app-shell-main-surface>
        <div class="thread-scroll-container"><div><div data-thread-user-message-navigation-content></div></div></div>
        <aside data-plugin-contextual-sidebar>
          <button aria-haspopup="menu" id="nav">A</button>
          <div id="list" class="stripes" style="height:400px"></div>
        </aside>
        <div data-app-shell-pane-content-viewport id="pane"></div>
      </main>
    </div>
    <div id="mount" class="fixed"><section role="region">
      <div id="plate" class="floatingSurface-next bg-surface-elevated-secondary" aria-hidden="true"></div>
      <aside role="status" aria-live="polite" id="notice"><div style="height:100%" class="stripes"></div></aside>
      <div data-floating-chat-surface>
        <div id="heading" class="stripes"></div>
        <div data-right-panel-composer-overlay-content><div data-codex-composer-root>
          <div data-composer-body><div style="height:100%" class="stripes"><button id="gear">B</button></div></div>
        </div></div>
      </div>
    </section></div>
    <div data-radix-popper-content-wrapper id="portal">
      <div role="menu" data-state="open" data-radix-menu-content aria-labelledby="nav"
          style="backdrop-filter:none!important">
        <div role="menuitemradio" class="stripes" tabindex="0"></div>
      </div>
    </div>`);
  await page.evaluate(({js,opaque})=>{
    const opts = ['balanced',10,50,true,true,true,true,true,opaque,true,true,true];
    new Function('aeroSettings','windowSignature','location',js)(
      opts,opts.join('/'),{origin:'app://-',pathname:'/index.html'});
  },{js,opaque});
  const settle = () => page.evaluate(async () => {
    for(let i=0;i<5;i++) await new Promise(requestAnimationFrame);
  });
  const menu = page.locator('#portal [role=menu]');
  async function measure() {
    await settle();
    const bytes = await page.screenshot();
    return page.evaluate(async ({src,zoom})=>{
      const image = new Image();
      image.src=src;
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=image.width;
      canvas.height=image.height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      const range = (x,y) => {
        const row=ctx.getImageData(x*zoom,y*zoom,28,1).data.filter((_,i)=>i%4===0);
        return Math.max(...row)-Math.min(...row);
      };
      // A menu crossing the top of the rounded plate must soften the edge
      // through the menu while preserving the original plate outside it.
      const plate = document.querySelector('#plate').getBoundingClientRect();
      const step = (x,y,w,h) => {
        const strip=ctx.getImageData(x,y,w,h).data.filter((_,i)=>i%4===0);
        return Math.max(...Array.from(strip.slice(1),(v,i)=>Math.abs(v-strip[i])));
      };
      const el=document.querySelector('#portal [role=menu]');
      const {top,left}=el.getBoundingClientRect();
      const action=range(left/zoom+12,top/zoom+8);
      ctx.clearRect(0,0,1,1);
      ctx.fillStyle=getComputedStyle(el).backgroundColor;
      ctx.fillRect(0,0,1,1);
      return {action,list:range(128,110),notice:range(390,335),heading:range(390,404),
        seam:step(390*zoom,plate.top-4,1,8),outside:step(590*zoom,plate.top-4,1,8),
        left:step(plate.left-4,410*zoom,8,1),right:step(plate.right-4,410*zoom,8,1),
        editor:range(390,454),edge:range(519,404),alpha:ctx.getImageData(0,0,1,1).data[3]};
    },{src:'data:image/png;base64,'+bytes.toString('base64'),zoom});
  }
  const navigation = await measure();
  await menu.evaluate(el=>{
    el.setAttribute('aria-labelledby','gear');
    el.parentElement.style.transform='translate(260px,240px)';
  });
  const composer = await measure();
  const sharp = n=>n>180, soft=n=>n<15;
  const summary = JSON.stringify({zoom,opaque,navigation,composer});
  assert(navigation.seam>30 && composer.seam<8 && composer.outside>30,summary);
  assert(soft(navigation.list) && sharp(navigation.heading) && sharp(navigation.notice) &&
    sharp(composer.list) && soft(composer.heading) && soft(composer.notice) &&
    soft(composer.editor) && sharp(composer.edge),summary);
  for (const shot of [navigation,composer]) {
    assert(sharp(shot.action),summary);
    assert(Math.abs(shot.alpha - (opaque ? 255 : 76.5))<1,summary);
  }
  assert.equal(await page.locator('#portal [data-aero-local-blur]').count(),Number(!opaque));
  await menu.locator('[role=menuitemradio]').click({trial:true});
  assert.equal(await page.locator('#mount').evaluate(el=>getComputedStyle(el).filter),'blur(0px)');
  if (!opaque) {
    // Cross both vertical edges. Grow the panel while the menu is open
    // so a filter retaining its initial width would cut the chat short.
    for (const [side,x,width] of [['left',210,390],['right',675,390],['right',675,475]]) {
      await menu.evaluate((el,{x,width})=>{
        document.querySelector('section').style.width=width+'px';
        el.parentElement.style.transform='translate('+(x-90)+'px,240px)';
      },{x,width});
      const shot=await measure();
      assert(shot[side]<10 && sharp(shot.action),JSON.stringify({side,width,shot}));
    }
    await menu.evaluate(el=>{
      document.querySelector('section').style.width='';
      el.parentElement.style.transform='translate(260px,240px)';
    });
    await settle();
    // Position changes can come from either portal, independently of size.
    await page.locator('section').evaluate(el=>el.style.transform='translateX(50px)');
    const moved=await measure();
    assert(soft(moved.heading) && sharp(moved.edge),JSON.stringify(moved));
    await page.locator('section').evaluate(el=>el.style.transform='translateX(230px)');
    await settle();
    assert.equal(await page.locator('section [style*="aero-transcript"]').count(),0);
    await page.locator('section').evaluate(el=>el.style.transform='');
    const returned=await measure();
    assert(soft(returned.heading) && soft(returned.notice) && sharp(returned.edge),JSON.stringify(returned));
    await menu.evaluate(el=>{
      el.removeAttribute('aria-labelledby');
      el.removeAttribute('data-radix-menu-content');
      el.parentElement.style.transform='';
    });
    const unlinked=await measure();
    assert(soft(unlinked.list) && sharp(unlinked.heading) && sharp(unlinked.notice),JSON.stringify(unlinked));
    assert.equal(await page.locator('section [style*="aero-transcript"]').count(),0);
    // While a different filter owns the frame, the adjacent chat cannot
    // stand in for the navigation behind this menu.
    await menu.evaluate(el=>{
      document.querySelector('#root').style.setProperty('filter','contrast(1.1)','important');
      el.setAttribute('data-radix-menu-content','');
      el.setAttribute('aria-expanded','true');
    });
    const owned=await measure();
    assert(soft(owned.list) && sharp(owned.action),JSON.stringify(owned));
    assert.equal(await page.locator('#root').evaluate(el=>el.style.filter),'contrast(1.1)');
    assert.equal(await page.locator('#aero-local-menu-blur').count(),0);
    // Never filter a popup through its own ancestor.
    await menu.evaluate(el=>{
      document.querySelector('#root').style.removeProperty('filter');
      el.parentElement.style.transform='translateY(240px)';
      document.querySelector('[data-floating-chat-surface]').append(el.parentElement);
    });
    await settle();
    assert.equal(await page.locator('[data-floating-chat-surface][style*="aero-transcript"]').count(),0);
    assert(sharp((await measure()).action));
  }
  await page.locator('#portal').evaluate(el=>el.remove());
  await settle();
  assert.equal(await page.locator('#aero-local-menu-blur,section [style*="aero-transcript"]').count(),0);
  await page.evaluate(()=>document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  assert.equal(await page.locator('[data-aero-local-blur],[style*="aero-transcript"]').count(),0);
}

(async () => {
  const browser = await chromium.launch({channel:'msedge'});
  try {
    const page = await browser.newPage();
    for (const dark of [false,true]) for (const opaque of [false,true])
      await checkMenus(page,dark,opaque);
    for (const dark of [false,true]) for (const contrast of [false,true])
      await check(page,dark,contrast);
    for (const dark of [false,true]) for (const embedded of [false,true]) {
      await checkOverlay(page,dark,true,embedded,dark);
      for (const opaque of [false,true]) await checkOverlay(page,dark,false,embedded,opaque);
    }
    console.log('PASS review navigation, dropdown pixels, floating controls and notices, motion, tab switches, Diff colors, high contrast and cleanup');
  } finally {
    await browser.close();
  }
})().catch(err => {console.error(err); process.exitCode = 1;});
