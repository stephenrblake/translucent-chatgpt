// Use the distributed renderer against both modal families, painted popovers,
// and nearby controls. No routes, English titles or generated style hashes.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { js } = require('./mod-source.cjs');

// A full-height embedded app can report its viewport as its intrinsic
// height. The editor dialog then uses the reported size for its next pass.
// A mod-owned border on the border-box shell subtracts height on every pass.
async function checkDialogSizing(page, zoom) {
  await page.setContent(`<!doctype html><html data-codex-window-type="electron" data-codex-os="win32">
    <style>
      body { margin:0;zoom:${zoom} }
      .codex-dialog { box-sizing:border-box;position:fixed;top:10px;left:20px;
        width:464px;height:720px;max-height:100%;border:0 solid;overflow:hidden }
      .codex-dialog > div, [data-mcp-app-frame], webview { display:block;height:100%;min-height:0 }
    </style>
    <div data-app-shell-frame data-app-shell-page-surface="true"></div>
    <div class="codex-dialog" role="dialog" data-state="open" style="height:312px">
      <div><div data-mcp-app-frame><webview></webview></div></div>
    </div>`);
  const sizing = await page.evaluate(async js => {
    const shell = document.querySelector('.codex-dialog');
    const guest = shell.querySelector('webview');
    const frame = () => new Promise(requestAnimationFrame);
    const size = () => [shell.offsetWidth,shell.offsetHeight,guest.clientWidth,guest.clientHeight];
    const stock = size();
    const opts = ['balanced',10,50,true,true,true,true,true,false,true,true,true];
    new Function('aeroSettings','windowSignature','location',js)(
      opts,'sizing',{origin:'app://-',pathname:'/index.html'});
    await frame();
    await frame();
    const active = shell.hasAttribute('data-aero-glass-dialog');
    const first = size();
    const passes = [];
    const observer = new ResizeObserver(() => {
      const next = guest.clientHeight;
      passes.push(next);
      requestAnimationFrame(() => { shell.style.height = next + 'px'; });
    });
    observer.observe(guest);
    for (let i=0;i<9;i++) await frame();
    observer.disconnect();
    await frame();
    const end = size();
    // Still accept genuine size changes driven by the app.
    shell.style.height = '244px';
    await frame();
    const changed = size();
    document.dispatchEvent(new Event('windhawk-untinted-aero-release'));
    const restored = size();
    return {stock,first,active,passes,end,changed,restored};
  },js);
  assert(sizing.active, 'The dialog should still receive glass');
  assert.deepEqual(sizing.end,sizing.stock,'Editor size drifted through ' + sizing.passes.join(', '));
  assert.deepEqual(sizing.first,sizing.stock);
  assert.deepEqual(sizing.changed,[464,244,464,244]);
  assert.deepEqual(sizing.restored,sizing.changed);
}

async function check(page, dark, opaque, full) {
  await page.setContent(`<!doctype html><html data-codex-window-type="electron" data-codex-os="win32"
    data-theme="${dark ? 'dark' : 'light'}"><style>
    :root { --color-surface:${dark ? 'black' : 'white'};color-scheme:${dark ? 'dark' : 'light'} }
    body { margin:0;zoom:${dark ? 1.25 : 1} }
    #root { height:540px }
    .panel, .bg-surface-elevated-secondary, #under, #dim, input, .bg-primary-soft {
      background:var(--color-surface); }
    .panel { position:fixed; left:40px; top:20px; width:310px; height:190px }
    #under,#dim { position:fixed;inset:0 }
    #action { background:tomato }
    </style><body>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <aside class="app-shell-left-panel"><button id="trigger">A</button></aside>
      <main data-app-shell-main-surface><div role="listbox" class="bg-surface-elevated-secondary" id="list"></div></main>
    </div>
    <div id="slot"></div></body>`);
  const settings = [full ? 'full' : 'balanced',10,50,false,true,false,false,true,opaque,true,true,true];
  await page.evaluate(({js, settings}) => new Function('aeroSettings','windowSignature','location',js)(
    settings,'test/'+settings.join('/'),{origin:'app://-',pathname:'/index.html'}), {js, settings});
  const settle = () => page.evaluate(async () => {
    for(let i=0;i<5;i++) await new Promise(requestAnimationFrame);
  });
  const slot = page.locator('#slot');
  const render = async html => {
    await slot.evaluate((el,html) => { el.innerHTML = html; }, html);
    await settle();
  };
  const alpha = async (s, expected) => {
    const value = await page.locator(s).evaluate(el => {
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.fillStyle = getComputedStyle(el).backgroundColor;
      ctx.fillRect(0,0,1,1);
      return ctx.getImageData(0,0,1,1).data[3]/255;
    });
    assert(Math.abs(value-expected)<.01, `${s} expected ${expected}, got ${value}`);
  };
  const modal = async count => {
    assert.equal(await page.locator('[data-aero-glass-dialog]').count(), count);
    assert.equal(await page.locator('#root[data-aero-modal-focus]').count(), Number(count>0));
    if (count) assert.equal(await page.locator('#root').evaluate(el=>getComputedStyle(el).filter), 'blur(4px)');
  };
  const fill = full ? .6 : dark ? .4 : .8;
  const standard = `<div class="codex-dialog-overlay" id="dim"></div>
    <div id="normal" class="panel codex-dialog" role="dialog" data-state="open"></div>`;
  const portal = `<div data-backdrop="fade"><div id="under"></div>
    <div data-modal-scroll="inside"><div><div id="portal" class="panel" role="alertdialog" data-state="open">
      <h2>Überprüfen</h2><div class="bg-primary-soft"><input type="email"></div>
      <button id="action" disabled>B</button></div></div></div></div>`;
  await render(standard);
  await modal(1);
  await alpha('#normal',fill);
  await alpha('#dim',.08);
  await page.locator('#normal').evaluate(el => el.innerHTML =
    '<div role="menu"><button role="menuitem">Action</button></div>');
  await settle();
  await modal(1);
  await render(portal);
  await modal(1);
  await alpha('#portal',fill);
  await alpha('#under',.08);
  await alpha('#action',1);
  assert(await page.locator('#action').isDisabled());
  await alpha('.bg-primary-soft',.25);
  await alpha('input',0);
  await page.locator('input').focus();
  assert.notEqual(await page.locator('.bg-primary-soft').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
  await render('<div id="open" role="dialog" class="panel"><h2>Other</h2></div>');
  await modal(0);
  for (const [key,val,count] of [['aria-modal','true',1],['aria-hidden','true',0],
    ['aria-hidden','false',1],['data-state','closed',0],['data-state','open',1],['aria-modal','false',0]]) {
    await page.locator('#open').evaluate((el,[k,v])=>el.setAttribute(k,v),[key,val]);
    await settle();
    await modal(count);
  }
  await render('<dialog id="native" class="panel">Native</dialog>');
  await page.locator('dialog').evaluate(el=>el.showModal());
  await settle();
  await modal(1);
  await alpha('#native',fill);
  await page.locator('dialog').evaluate(el=>el.close());
  await settle();
  await modal(0);
  // Search, non-modal Radix dialogs, native controls and embedded viewers
  // must not turn into a frame-wide modal, even when their titles match.
  for (const special of ['class="panel codex-dialog unified-search-dialog" aria-modal="true"',
    'class="panel codex-dialog command-menu-dialog" aria-modal="true"',
    'class="panel" data-slot="popover-content"', 'class="panel" data-stripe-checkout-dialog aria-modal="true"']) {
    await render(`<div ${special} id="exclude" role="dialog" data-state="open"><h2>Create a space</h2></div>`);
    await modal(0);
    await alpha('#exclude',1);
  }
  await render(standard.replace('data-state="open">','data-state="open"><div data-image-viewer-canvas></div>'));
  await modal(0);
  await render(standard.replace('data-state="open">','data-state="open"><div data-share-dialog-suggestions-boundary></div>'));
  assert.equal(await page.locator('[data-aero-share-overlay]').count(),1);
  await modal(0);
  await render('<div data-radix-popper-content-wrapper><div role="dialog" data-slot="popover-content" ' +
    'class="panel bg-surface-elevated-secondary" data-state="open" id="info">Info</div></div>');
  await modal(0);
  await alpha('#info',.2);
  await page.locator('#info').evaluate(el=>el.innerHTML='<div data-activity-inline-preview>Aktivität</div>');
  await settle();
  await alpha('#info',.45);
  await alpha('#list',1);
  const popover = (kind,body) => `<div data-radix-popper-content-wrapper>
    <div class="panel bg-surface-elevated-secondary ${kind==='shadow'?'shadow-(--menu-box-shadow)':''}"
      id="popup" data-state="open" ${kind==='list'?'role="listbox"':'role="dialog" data-slot="popover-content"'}>${body}</div></div>`;
  for (const [kind,body] of [['shadow','A'],['rows','<button data-menu-row-content>B</button>'],
    ['list','<button role="option">C</button>']]) {
    await render(popover(kind,body));
    await modal(0);
    await alpha('#popup',opaque ? 1 : .3);
    assert.equal(await page.locator('#popup[data-aero-local-blur]').count(), Number(!opaque));
    // Transfer focus before the outgoing menu has unmounted.
    await slot.evaluate((el,html)=>el.insertAdjacentHTML('beforeend',html),portal);
    await settle();
    await modal(1);
    assert.equal(await page.locator('#aero-local-menu-blur').count(),0);
    await page.locator('[data-backdrop]').evaluate(el=>el.remove());
    await settle();
    await modal(0);
    assert.equal(await page.locator('#popup[data-aero-local-blur]').count(),Number(!opaque));
  }
  await render(popover('rows','<div role="menu" style="background:white" id="inner">Inner</div>'));
  assert.equal(await page.locator('#popup[data-aero-local-blur]').count(),Number(!opaque));
  assert.equal(await page.locator('#inner[data-aero-glass-menu]').count(),0);
  await alpha('#popup',opaque?1:.3);
  await alpha('#inner',0);
  await render('<div role="tooltip" data-slot="tooltip-content" class="panel bg-surface-elevated-secondary">T</div>');
  assert.equal(await page.locator('[data-aero-glass-menu]').count(),0);
  await render(standard + portal);
  await modal(2);
  await page.locator('#normal').evaluate(el=>el.remove());
  await settle();
  await modal(1);
  await page.evaluate(()=>document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  await modal(0);
  await alpha('#under',1);
  await alpha('#portal',1);
  assert.equal(await page.locator('[data-aero-glass-menu],[data-aero-share-overlay],[data-aero-local-blur]').count(),0);
}
(async()=>{
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    const page = await browser.newPage({offline:true});
    await page.route('**/*',route=>route.abort());
    page.setDefaultTimeout(2500);
    for(const zoom of [1,1.25]) await checkDialogSizing(page,zoom);
    for(const dark of [false,true]) for(const opaque of [false,true]) await check(page,dark,opaque,opaque);
    console.log('PASS modal owners, overlays, Search exclusion, special popovers, menu handoff and teardown');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
