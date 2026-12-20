const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { js } = require('./mod-source.cjs');

// Sample the composited image, including the backing behind the inner card.
async function checkGlass(page) {
  await page.evaluate(() => {
    document.querySelector('main').innerHTML = '<div id="pattern" style="height:600px"></div>';
    document.body.style.setProperty('--color-background-danger-solid', '#e02e2a');
    document.body.style.setProperty('--color-background-warning-solid', '#fb6a22');
    document.body.style.setProperty('--color-background-neutral-solid', '#303030');
  });
  for (const [variant,expected] of [
    ['success-solid',.46],['danger-solid',.46],['warning-solid',.46],
    ['success-surface',.46],['danger-surface',.46],['warning-surface',.46],
    ['neutral-solid',.4],['surface-elevated-secondary',.5],
  ]) {
    await page.evaluate(v => { window.card.className = 'alert-root bg-' + v; }, variant);
    const samples = [];
    for (const bg of ['black','white','repeating-linear-gradient(90deg,black 0 4px,white 4px 8px)',
      'repeating-linear-gradient(90deg,black 0 12px,white 12px 24px)']) {
      await page.locator('#pattern').evaluate((el,bg) => el.style.background = bg,bg);
      const png = await page.screenshot({clip:{x:60,y:180,width:240,height:4}});
      samples.push(await page.evaluate(async src => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.drawImage(img,0,0);
        function sample(x) {
          const data = ctx.getImageData(x,0,40,4).data;
          const red = data.filter((_,i) => i%4 === 0);
          return {mean:red.reduce((a,b) => a+b,0)/red.length,range:Math.max(...red)-Math.min(...red),
            rgb:[...data.slice(0,3)]};
        }
        return {outside:sample(0),edge:sample(70),inside:sample(140)};
      },'data:image/png;base64,'+png.toString('base64')));
    }
    const [black,white,stripes,lines] = samples;
    for (const shot of [black,white])
      assert.deepEqual(shot.edge.rgb,shot.inside.rgb,variant + ' border and center differ');
    const delta = white.outside.mean-black.outside.mean;
    const transmission = (white.inside.mean-black.inside.mean)/delta;
    if (expected === .46) {
      const [r,g,b] = black.inside.rgb;
      assert(Math.min(r,g,b) <= 1 && Math.max(r,g,b) >= 255 * (1-expected) * .5, 'Washed out ' + variant);
      if (variant.startsWith('success')) assert(g > r && g > b);
      if (variant.startsWith('warning')) assert(r > g && g > b);
      if (variant.startsWith('danger')) assert(r > g && r > b);
    }
    assert(delta > 245 && Math.abs(transmission-expected)<.02);
    assert(stripes.outside.range > 245 && stripes.inside.range < 5);
    // Preserve line-sized variation while suppressing individual strokes.
    assert(lines.inside.range > 30 && lines.inside.range < delta * expected * .95);
    assert(Math.abs(stripes.inside.mean-(white.inside.mean+black.inside.mean)/2)<5);
  }
  await page.evaluate(() => { window.card.className = 'alert-root bg-success-solid'; });
}

async function check(page, opaque) {
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron">
    <style>
      :root { color-scheme:light dark }
      body { margin:0; --color-surface:Canvas; --color-background-success-solid:#00a251 }
      #root { height:600px; background:repeating-linear-gradient(90deg,black 0 4px,white 4px 8px) }
      [data-sonner-toast] { position:fixed; top:140px; left:120px; padding:10px;
        transition:transform .3s,opacity .3s; transform:translateY(-100%); opacity:0 }
      [data-mounted=true] { transform:translateY(0); opacity:1 }
      [data-removed=true] { transform:translateY(-100%); opacity:0 }
      [data-swipe-out=true] { animation:swipe .2s ease-out forwards }
      @media (prefers-reduced-motion:reduce) {
        [data-sonner-toast] { transition:none!important; animation:none!important }
      }
      @keyframes swipe { from {transform:translateX(0);opacity:1}
        to {transform:translateX(250px);opacity:0} }
      .backing { background:white }
      .alert-root,[data-dismissible] { width:240px;height:64px;border-radius:14px;
        box-sizing:border-box;border:1px solid rgba(200,30,60,.6) }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true"><main></main></div>
    <div class="codex-toast-area"></div>`);
  await page.evaluate(({js,opaque}) => {
    const install = new Function('aeroSettings','windowSignature','location',js);
    window.preset = (mode, chat, enabled) => {
      const settings = [mode,61,chat,true,true,true,true,true,opaque,true,true];
      if (enabled !== undefined) settings.push(enabled);
      install(settings,settings.join('/'),{origin:'app://-',pathname:'/index.html'});
    };
    window.preset('balanced',68);
    window.area = document.querySelector('.codex-toast-area');
    window.area.innerHTML = '<div data-sonner-toast><div class="backing">' +
      '<div class="alert-root bg-success-solid"></div></div></div>';
    window.item = window.area.firstChild;
    window.card = window.item.querySelector('.alert-root');
    window.tick = () => new Promise(requestAnimationFrame);
  }, {js,opaque});
  await page.waitForSelector('.alert-root[data-aero-local-blur]');
  // Finish the first filtered paint before timing the entry transition.
  await page.screenshot({clip:{x:120,y:60,width:260,height:84}});
  const move = async (key,value) => {
    const result = await page.evaluate(async ([key,value]) => {
      window.item.dataset[key] = value;
      let maxError = 0, frames = 0, fading = 0, previous = 1;
      const entering = key === 'mounted';
      const duration = Math.max(...window.item.getAnimations().map(a => a.effect.getTiming().duration));
      do {
        await window.tick();
        // Sample after all animation callbacks for this frame.
        await new Promise(resolve => setTimeout(resolve,0));
        const zone = document.querySelector('#aero-local-menu-blur feImage');
        const svg = decodeURIComponent(zone.getAttribute('href').split(',')[1]);
        const rect = new DOMParser().parseFromString(svg,'image/svg+xml').querySelector('rect');
        const b = window.card.getBoundingClientRect();
        const base = document.querySelector('#root').getBoundingClientRect();
        const z = document.querySelector('#root').currentCSSZoom || 1;
        const alpha = Number(getComputedStyle(window.item).opacity);
        const mask = Number(rect.getAttribute('opacity') ?? 1);
        if (entering || alpha >= 1/3) {
          if (mask !== Number(alpha > 0)) throw Error('Blur weakened too early');
        } else {
          if (mask > previous || (alpha === 0 && mask !== 0)) throw Error('Lingering exit mask');
          if (mask > 0 && mask < 1) fading++;
        }
        previous = mask;
        maxError = Math.max(maxError,
          Math.abs(+zone.getAttribute('x') + +rect.getAttribute('x') - (b.left-base.left)/z),
          Math.abs(+zone.getAttribute('y') + +rect.getAttribute('y') - (b.top-base.top)/z));
        if (alpha > 0 && alpha < 1) frames++;
      } while (window.item.getAnimations().some(a => a.playState === 'running'));
      return {key,frames,maxError,fading,duration,previous};
    }, [key,value]);
    assert(result.frames > 2 && result.maxError < 0.1, JSON.stringify(result));
    if (key === 'mounted') assert.equal(result.duration,300);
    else assert(result.duration === 200 && result.fading > 0 && result.previous === 0);
  };
  await move('mounted','true');
  // A live toggle must restore the inner card, backing and stock exit
  // transition without waiting for a new notification.
  const stock = await page.evaluate(async () => {
    window.preset('balanced',68,false);
    window.item.dataset.removed = 'true';
    await window.tick();
    const result = {
      fill:getComputedStyle(window.card).backgroundColor,
      border:getComputedStyle(window.card).borderTopColor,
      backing:getComputedStyle(window.card.parentElement).backgroundColor,
      duration:getComputedStyle(window.item).transitionDuration,
      markers:document.querySelectorAll('[data-aero-local-blur],#aero-local-menu-blur').length,
    };
    window.item.dataset.removed = 'false';
    await Promise.all(window.item.getAnimations().map(a => a.finished));
    window.preset('balanced',68,true);
    await window.tick();
    return result;
  });
  assert.deepEqual(stock, {
    fill:'rgba(0, 0, 0, 0)', border:'rgba(200, 30, 60, 0.6)',
    backing:'rgb(255, 255, 255)', duration:'0.3s, 0.3s', markers:0,
  });
  assert.equal(await page.locator('.backing').evaluate(e => getComputedStyle(e).backgroundColor),
    'rgba(0, 0, 0, 0)');
  // Change settings while the same toast is still mounted.
  for (const [mode,chat,expected] of [
    ['full',68,.46], ['low',68,.6072], ['custom',0,.46], ['custom',68,.5688],
    ['custom',100,.62], ['balanced',68,.54],
  ]) {
    const alpha = await page.evaluate(async ([mode,chat]) => {
      window.preset(mode,chat);
      await window.tick();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.fillStyle = getComputedStyle(window.card).backgroundColor;
      ctx.fillRect(0,0,1,1);
      return ctx.getImageData(0,0,1,1).data[3];
    }, [mode,chat]);
    assert(Math.abs(alpha-255*expected) <= 1, mode + ' alpha ' + alpha);
  }
  await checkGlass(page);
  if (!opaque) {
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
      '<div id="portal" data-radix-popper-content-wrapper><div role="menu" data-slot="popover-content" ' +
      'data-state="open" style="position:fixed;left:400px;top:60px;width:200px;height:200px">' +
      '<div data-model-picker-view="simple"><button>Model</button></div></div></div>'));
    const filter = page.locator('#aero-local-menu-blur');
    await filter.locator('feImage[result="menuMask"]').waitFor({state:'attached',timeout:3000});
    assert.deepEqual(await filter.locator('feGaussianBlur').evaluateAll(nodes =>
      nodes.map(n => n.getAttribute('stdDeviation'))), ['4','12']);
    await checkGlass(page);
    await page.locator('#portal').evaluate(el => el.remove());
    await filter.locator('feImage[result="menuMask"]').waitFor({state:'detached',timeout:3000});
    assert.equal(await filter.locator('feImage[result="toastMask"]').count(),1);
  }
  await page.evaluate(() => {
    window.area.insertAdjacentHTML('beforeend','<div data-sonner-toast data-mounted="true" style="top:240px">' +
      '<div data-dismissible="false" class="rounded-2xl"></div></div>');
  });
  await page.waitForSelector('[data-dismissible][data-aero-local-blur]');
  assert.equal(await page.locator('[data-dismissible]').evaluate(e => getComputedStyle(e).borderColor),
    'rgba(0, 0, 0, 0)');
  await move(opaque ? 'swipeOut' : 'removed','true');
  await page.evaluate(() => window.item.remove());
  assert.equal(await page.locator('[data-aero-local-blur]').count(),1);
  assert.equal(await page.locator('#aero-local-menu-blur feImage').getAttribute('y'),'250');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(() => { window.area.firstChild.dataset.removed = 'true'; });
  assert.equal(await page.evaluate(() => window.area.firstChild.getAnimations().length),0);
  await page.evaluate(() => window.area.replaceChildren());
  assert.equal(await page.locator('#aero-local-menu-blur').count(),0);
  await page.evaluate(async () => {
    window.area.append(window.item);
    await window.tick();
    document.dispatchEvent(new Event('windhawk-untinted-aero-release'));
    await window.tick();
  });
  assert.equal(await page.locator('[data-aero-local-blur],#aero-local-menu-blur').count(),0);
}

(async () => {
  const browser = await chromium.launch({channel:'msedge'});
  try {
    for (const opaque of [false,true]) {
      const page = await browser.newPage({colorScheme:opaque?'dark':'light'});
      page.on('pageerror',e => { throw e; });
      await check(page,opaque);
      await page.close();
    }
    console.log('PASS notification tint, motion, reduced motion and cleanup');
  } finally { await browser.close(); }
})();
