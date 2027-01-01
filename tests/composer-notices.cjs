// The stock Beacon is a live aside. Exercise a changed CSS module name and the
// earlier bg-surface markup too. No production notice content or actions.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { js } = require('./mod-source.cjs');

async function contrast(page) {
  const bytes = await page.screenshot();
  return page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image,0,0);
    const box = document.querySelector('#notice').getBoundingClientRect();
    const range = (x,y) => {
      const row = ctx.getImageData(x,y,40,1).data.filter((_,i) => i % 4 === 0);
      return Math.max(...row) - Math.min(...row);
    };
    const x = box.left + box.width / 2;
    return {inside:range(x,box.top + box.height / 2), beside:range(10,box.top + box.height / 2),
      above:range(x,box.top - 16)};
  },'data:image/png;base64,' + bytes.toString('base64'));
}

async function check(page, native, tweaks, dark) {
  const theme = dark ? 'dark' : 'light';
  await page.setContent(`<!doctype html><html data-codex-window-type="electron" data-codex-os="win32"
    data-theme="${theme}">
    <style>
      :root {color-scheme:${theme};--color-surface:Canvas;--color-surface-elevated:Canvas}
      body {margin:0;zoom:${dark ? 1.25 : 1}}
      #root {width:740px;position:relative}
      .thread-scroll-container {height:520px;overflow:auto}
      [data-thread-user-message-navigation-content] {height:1900px;
        background:repeating-linear-gradient(90deg,black 0 5px,white 5px 10px)}
      [data-thread-scroll-footer] {position:sticky;--height:88px;top:calc(100% - var(--height) - 90px);
        bottom:10px;width:80%;margin:auto}
      #notice {height:var(--height);border-radius:24px}
      .surface-example,.replacement {background:var(--color-surface-elevated)}
      .bg-surface {background:var(--color-surface)}
      .bg-background-danger-surface {background:firebrick}
      .surface-icon {background:tomato}
      .from-surface {background:linear-gradient(black,white)}
      .absolute {position:absolute;bottom:0;height:3px;width:100%;pointer-events:none}
      [data-composer-body] {height:80px;border-radius:20px}
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <div data-app-shell-surface-backing></div>
      <main data-app-shell-main-surface>
        <div class="thread-scroll-container" ${native ? 'data-mcp-app-scroll-host' : ''}>
          <div id="layer"><div data-thread-user-message-navigation-content></div></div>
          <div data-thread-scroll-footer>
            <div id="slot" data-pip-obstacle="thread-footer-leading"><div>
              <aside id="notice" aria-live="polite" role="status" class="surface-example">
                <button class="surface-icon">Action</button>
              </aside>
            </div></div>
            <div data-thread-composer-backdrop>
              <div aria-hidden="true" class="absolute pointer-events-none from-surface"></div>
              <div aria-hidden="true" class="absolute pointer-events-none bg-surface"></div>
              <div data-composer-surface-variant="default"><div data-composer-body></div></div>
            </div>
          </div>
        </div>
        <aside id="unrelated" class="surface-example" role="status" aria-live="polite">Other</aside>
        <div data-thread-scroll-footer>
          <aside id="unpaired" class="surface-example" role="status">No transcript underneath</aside>
        </div>
      </main>
    </div>`);
  const settle = () => page.evaluate(async () => {
    for (let i=0;i<5;i++) await new Promise(requestAnimationFrame);
  });
  const notice = page.locator('#notice');
  const paint = selector => page.locator(selector).evaluate(el => getComputedStyle(el).backgroundColor);
  const stock = await paint('#notice');
  const icon = await paint('.surface-icon');
  await page.evaluate(({js,tweaks,dark}) => {
    const opts = ['balanced',10,50,true,true,true,true,true,dark,true,tweaks,true];
    new Function('aeroSettings','windowSignature','location',js)(
      opts,opts.join('/'),{origin:'app://-',pathname:'/index.html'});
  }, {js,tweaks,dark});
  await settle();
  for (const [name,role,scroll,height,leading] of [
    ['surface-example','status',0,88,true], ['replacement','alert',340,124,false],
    ['replacement',null,460,96,true], ['notice bg-background-danger-surface','alert',700,88,false],
    ['bg-surface',null,900,72,false],
  ]) {
    await notice.evaluate((el,{name,role,scroll,height,leading}) => {
      el.className = name;
      document.querySelector('#slot').dataset.pipObstacle = leading ? 'thread-footer-leading' : 'thread-footer';
      if (role) el.setAttribute('role',role);
      else { el.removeAttribute('role'); el.removeAttribute('aria-live'); }
      el.closest('[data-thread-scroll-footer]').style.setProperty('--height',height + 'px');
      el.closest('.thread-scroll-container').scrollTop = scroll;
    },{name,role,scroll,height,leading});
    await settle();
    const label = JSON.stringify({native,tweaks,dark,name});
    const sample = await contrast(page);
    assert(sample.beside>200 && sample.above>200 && sample.inside<10,
      `${label} contrast ${JSON.stringify(sample)}`);
    const color = await paint('#notice');
    if (name.includes('danger')) assert.equal(color,'rgb(178, 34, 34)');
    else {
      assert.notEqual(color,'rgba(0, 0, 0, 0)',label);
      assert.notEqual(color,stock,label);
    }
    assert.equal(await notice.getAttribute('data-aero-stationary-glass'),'',label);
    assert.equal(await page.locator('feImage[result="shield"]').count(),1,label);
    assert.equal(await paint('.surface-icon'),icon);
    await page.locator('.surface-icon').click({trial:true});
    assert.equal(await paint('#unrelated'),stock);
    assert.equal(await paint('#unpaired'),stock);
    assert.equal(await page.locator('#unrelated[data-aero-stationary-glass]').count(),0);
    assert.equal(await paint('.absolute.bg-surface'),'rgba(0, 0, 0, 0)');
    assert.equal(await page.locator('.from-surface').evaluate(el=>getComputedStyle(el).backgroundImage),'none');
  }
  // The notice and a dropdown can share one transcript. If the app takes
  // over its filter, keep the notice readable until shielding can resume.
  await page.evaluate(()=>{
    document.querySelector('#root').style.setProperty('filter','contrast(1.15)','important');
    document.querySelector('#layer').style.setProperty('filter','contrast(1.1)','important');
    document.body.insertAdjacentHTML('beforeend',
      '<div id="pop" role="menu" data-radix-menu-content data-state="open" ' +
      'style="position:fixed;left:85px;top:40px;width:140px;height:60px"></div>');
  });
  const checkStock = async () => {
    await settle();
    assert.deepEqual(await page.locator('#layer').evaluate(el=>
      [el.style.filter,el.style.getPropertyPriority('filter')]),['contrast(1.1)','important']);
    assert.equal(await paint('#notice'),stock);
    assert.equal(await notice.getAttribute('data-aero-stationary-glass'),null);
    assert.equal(await page.locator('feImage[result="shield"]').count(),0);
    assert((await contrast(page)).inside<10);
  };
  await checkStock();
  // A scrollable block crosses only the left part of the footer. It
  // cannot shield the rest of the warning in place of the transcript.
  await page.locator('[data-thread-user-message-navigation-content]').evaluate(content=>{
    content.innerHTML = '<div style="height:1200px"></div>' +
      '<div data-scroll-container style="width:200px;height:240px;overflow:auto">' +
      '<pre style="width:600px">example</pre></div>';
  });
  await checkStock();
  const block = page.locator('#layer [data-scroll-container]');
  const rect = await block.boundingBox(), box = await notice.boundingBox();
  assert(rect.y < box.y && rect.y+rect.height > box.y+box.height &&
    rect.x+rect.width > box.x && rect.x+rect.width < box.x+box.width/2);
  assert.equal(await block.evaluate(el=>getComputedStyle(el).filter),'none');
  await page.locator('#pop').evaluate(el=>el.remove());
  await checkStock();
  await page.evaluate(()=>{
    for (const el of document.querySelectorAll('#root,#layer')) el.style.removeProperty('filter');
    document.querySelector('#notice').setAttribute('role','alert');
  });
  await settle();
  assert.equal(await notice.getAttribute('data-aero-stationary-glass'),'');
  assert.equal(await page.locator('feImage[result="shield"]').count(),1);
  assert((await contrast(page)).inside<10);
  await notice.evaluate(el=>el.remove());
  await settle();
  assert.equal(await page.locator('feImage[result="shield"]').count(),0);
  assert.equal(await page.locator('[data-composer-surface-variant][data-aero-stationary-glass]').count(),1);
  await page.evaluate(()=>document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  assert.equal(await paint('.absolute.bg-surface'),stock);
  assert.equal(await page.locator('[data-aero-stationary-glass]').count(),0);
}

(async () => {
  const browser = await chromium.launch({channel:'msedge'});
  try {
    for (const dark of [false,true]) {
      for (const [native,tweaks] of [[false,true],[true,false],[true,true]]) {
        const page = await browser.newPage({viewport:{width:1000,height:760}});
        await check(page,native,tweaks,dark);
        await page.close();
      }
    }
    console.log('PASS composer notice paint, scroll shielding, controls, footer fades and cleanup');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
