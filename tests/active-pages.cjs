// Compare the divider with both reserved scrollbar gutters. A stronger
// test color makes a single missing or doubled pixel easy to distinguish.
async function dividerGaps(page) {
  const head = page.locator('[data-sticky]');
  const {x,y,width,height} = await head.boundingBox();
  const box = await page.locator('[data-app-shell-inline-page-header]').boundingBox();
  if (x - box.x < 3 || box.x + box.width - x - width < 3)
    throw Error('Missing scrollbar gutters in the divider fixture');
  const samples = [];
  for (const visible of [true,false]) {
    await head.evaluate((el,on) => {
      el.classList.toggle('border-subtle', on);
      el.classList.toggle('border-transparent', !on);
    }, visible);
    const row = Math.round(y + height) - 1;
    const png = await page.screenshot({omitBackground:true,
      clip:{x:0,y:row,width:page.viewportSize().width,height:Math.floor(box.y+box.height-row)},
      style:'#results { visibility:hidden !important }' +
        '#list [data-app-shell-inline-page-header]::-webkit-scrollbar-thumb { background-color:fuchsia !important }'});
    samples.push(await page.evaluate(async ({src,box}) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      // A reserved gutter alone is insufficient. Confirm the browser painted
      // the real thumb below the divider before trusting the sampled pixels.
      const strip = ctx.getImageData(Math.floor(box.x+box.width-5),0,1,image.height).data;
      if (!strip.some((v,i) => i % 4 === 0 && v === 255 && strip[i+1] === 0 && strip[i+2] === 255))
        throw Error('Scrollbar thumb missing from the divider fixture');
      return [box.x+2,box.x+box.width/2,box.x+box.width-3].map(px =>
        ctx.getImageData(Math.floor(px),0,1,1).data[3]);
    }, {src:'data:image/png;base64,' + png.toString('base64'),box}));
  }
  const [on,off] = samples;
  const uneven = row => Math.max(...row) - Math.min(...row) > 2;
  if (uneven(on) || uneven(off) || on[1] <= off[1] + 20)
    return 'inline divider alpha at left, center, right when shown ' + on + ' and hidden ' + off;
}

// The panel floats over a moving map. A computed blur alone doesn't prove
// the compositor sampled the canvas, especially in a transparent window.
async function mapContrast(page, rename) {
  await page.evaluate(rename => {
    document.querySelector('#list').dataset.appShellActivePage = 'false';
    document.querySelector('#maps').dataset.appShellActivePage = 'true';
    if (rename) {
      for (const el of document.querySelectorAll('[data-map-transition]')) el.removeAttribute('data-map-transition');
      document.querySelector('[data-immersive-map-fullscreen]').removeAttribute('data-immersive-map-fullscreen');
    }
    const canvas = document.querySelector('#maps canvas');
    const ctx = canvas.getContext('2d');
    for (let x = 0; x < canvas.width; x += 4) {
      ctx.fillStyle = x % 8 ? 'white' : 'black';
      ctx.fillRect(x, 0, 4, canvas.height);
    }
  }, rename);
  const box = await page.locator('#floating [contenteditable]').boundingBox();
  const png = await page.screenshot({omitBackground:true,clip:{
    x:Math.floor(box.x+box.width/2), y:Math.floor(box.y+box.height/2), width:Math.ceil(box.width*.7), height:1,
  }});
  return page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image,0,0);
    const contrast = x => {
      const pixels = ctx.getImageData(x,0,40,1).data.filter((_,i) => i % 4 === 0);
      return Math.max(...pixels) - Math.min(...pixels);
    };
    return [contrast(0),contrast(image.width-40)];
  }, 'data:image/png;base64,' + png.toString('base64'));
}

// Same inline page primitives under an unfamiliar wrapper. The stand-in
// webview has an inline host color and a separate, opaque guest drawing.
async function inlineDashboard(page, input, theme, failures) {
  const check = (ok, message) => { if (!ok) failures.push(theme + ' ' + message); };
  const settle = () => page.evaluate(async () => {
    for (let n = 0; n < 5; n++) await new Promise(requestAnimationFrame);
  });
  const style = (s,p = 'backgroundColor') => page.locator(s).evaluate((el,k) => getComputedStyle(el)[k],p);
  const clear = 'rgba(0, 0, 0, 0)';
  const solid = theme === 'dark' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)';
  await page.addStyleTag({content:`
    #list #results { background:none; max-width:768px }
    .bg-surface-card { background:var(--color-surface) }
    #suggestion:hover { background:lime }
    .from-surface { background-image:linear-gradient(transparent,var(--color-surface)) }
    #list webview { display:block }
    #guest { display:block;height:880px;background:var(--color-surface) }
    #pinned { position:absolute;bottom:0;width:100%;z-index:10 }
    #pinned [contenteditable] { height:32px }
  `});
  await page.locator('#results').evaluate((results,form) => {
    results.className = 'future-layout';
    results.closest('[data-space-browse]').removeAttribute('data-space-browse');
    results.closest('[data-app-shell-inline-page-header]').scrollTop = 0;
    results.innerHTML = `<div role="tabpanel">
      <button id="suggestion" type="button" aria-labelledby="title" aria-describedby="description" class="bg-surface-card">
        <span id="title">A</span><span id="description" class="text-suggestion-description">B</span></button>
      <button id="ordinary" class="bg-surface-card">C</button>
      <div style="margin-inline:-8px"><div data-mcp-app-frame="true">
        <webview id="embedded" style="background-color:var(--color-surface)"><span id="guest"></span></webview>
      </div></div>
      <webview id="other-view" style="background-color:var(--color-surface)"></webview>
      <div id="decoration" aria-hidden="true" class="pointer-events-none absolute from-surface"></div>
      <div id="unrelated" data-composer-trailing-controls></div>
    </div>`;
    results.closest('main').insertAdjacentHTML('beforeend', `<div id="pinned" class="thread-composer-gutters">
      <div><div class="pointer-events-none absolute">
        <div id="wash" aria-hidden="true" class="pointer-events-none absolute from-surface via-surface"></div>
      </div><div class="pointer-events-auto"><small>Disclaimer</small>${form}</div></div></div>`);
  },input);
  await settle();
  const card = await style('#suggestion');
  check(card !== solid && card !== clear && await style('#ordinary') === solid, 'suggestion card tint or scope');
  await page.locator('#suggestion').hover();
  check(await style('#suggestion') === 'rgb(0, 255, 0)', 'suggestion hover lost');
  await page.mouse.move(0,0);
  check(await style('#wash','backgroundImage') === 'none' &&
    await style('#decoration','backgroundImage') !== 'none', 'pinned composer fade or unrelated decoration');
  check(await style('#pinned [data-composer-trailing-controls]') === clear &&
    await style('#unrelated') === solid, 'composer controls outside chat or unrelated fill');
  check(await style('#embedded') !== solid && await style('#guest') === solid &&
    await style('#other-view') === solid, 'embedded host paint or guest isolation');
  await page.locator('[data-app-shell-inline-page-header]').evaluate(el => el.scrollTop = 460);
  await settle();
  check((await style('#results','filter')).includes('url('), 'embedded results lost header mask after wrapper change');
  const band = await page.locator('[data-sticky]').boundingBox();
  const guest = await page.locator('#guest').boundingBox();
  const png = await page.screenshot({omitBackground:true});
  const samples = await page.evaluate(async ({src,band,guest}) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.canvas.width = img.width;
    ctx.canvas.height = img.height;
    ctx.drawImage(img,0,0);
    const a = (x,y) => ctx.getImageData(Math.floor(x),Math.floor(y),1,1).data[3];
    const y = band.y + band.height * .65;
    const center = guest.x + guest.width/2;
    return [a(guest.x-3,y),a(guest.x+3,y),a(center,y),a(guest.x+guest.width-3,y),
      a(guest.x+guest.width+3,y),a(center,band.y+band.height+16),a(guest.x+3,band.y+band.height+16)];
  }, {src:'data:image/png;base64,' + png.toString('base64'), band,guest});
  const [left,inside,center,right,outside,below,overhang] = samples;
  check(Math.abs(left-inside)<6 && Math.abs(outside-right)<6 && center<245 &&
    below===255 && overhang===255, 'embedded header edge, center or clipped guest ' + samples);
}

// Replay the desktop shell with cached pages. No live account or app code.
async function activePages(browser, js, dark, {inline, dot, composer} = {}) {
  const page = await browser.newPage({viewport:{width:1120, height:720}, offline:true});
  try {
    await page.route('**/*', route => route.abort());
    const theme = dark ? 'dark' : 'light';
    const zoom = dark ? 1.25 : 1;
    const shell = (id, body) => `<section id="${id}" data-app-shell-active-page="${id === 'list'}">
      <div data-app-shell-surface-backing aria-hidden="true"></div>
      <main data-app-shell-main-surface>${body}</main>
    </section>`;
    const chat = `<header data-app-shell-main-titlebar></header>
      <div hidden><div class="thread-scroll-container"><div><div data-thread-user-message-navigation-content></div></div></div></div>
      <div class="thread-scroll-container" data-mcp-app-scroll-host><div>
        <div data-thread-user-message-navigation-content style="height:1200px">Chat</div></div>
        <div data-thread-scroll-footer><div data-composer-body></div></div>
      </div>`;
    const list = `<div data-space-browse id="list-frame"><div id="page">
      <div data-app-shell-inline-page-header><div id="body">
        <div data-sticky data-expand-search class="border-transparent"><button>Search</button></div>
        <div class="mx-auto flex w-full flex-1 flex-col" id="results"></div>
      </div></div></div></div>`;
    const messaging = `<div data-app-shell-main-pane>
      <div id="fade" class="pointer-events-none w-[anchor-size(width)] text-surface bg-[image:var(--app-shell-content-fade)]" aria-hidden="true"></div>
      <div class="messaging-root messaging-embedded"><div class="conversation-viewport">
        <div class="messages-scroll"></div>
      </div></div></div>`;
    // Maps uses the chat form directly. Home paints the body and the
    // floating panel paints its wrapper. Neither requires a Codex root.
    const input = (id,placement,layout) => `<form id="${id}" data-composer-placement="${placement}" data-chatgpt-composer>
      <div data-composer-surface-variant="default" data-composer-radius-variant="default" data-composer-layout="${layout}">
        <div data-composer-body ${placement === 'home' ? 'data-composer-layout="' + layout + '"' : ''}>
          <div contenteditable="true"></div>
          <div data-composer-trailing-controls="true" class="rounded-full"><button type="button"></button></div>
        </div>
      </div></form>`;
    const maps = input('multiline','home','multiline') + input('single','home','single-line') +
      `<div data-immersive-map-fullscreen style="position:relative">
        <div style="position:absolute;inset:0"><div data-map-transition="map">
          <canvas width="560" height="80"></canvas>
        </div></div>
        <div data-map-transition="composer" style="position:relative">
          <div>${input('floating','panel','single-line')}</div>
        </div>
      </div>`;
    await page.setContent(`<!doctype html>
      <html data-codex-os="win32" data-codex-window-type="electron" data-theme="${theme}">
      <style>
        :root { --spacing:.25rem; --color-surface:${dark ? 'black' : 'white'};
          --tw-border-style:solid; --color-border-subtle:rgb(127 127 127 / 50%) }
        .border-subtle { border-color:var(--color-border-subtle) }
        .border-transparent { border-color:transparent }
        * { box-sizing:border-box }
        body { margin:0;zoom:${zoom} }
        [data-app-shell-active-page="false"] { display:none }
        section { position:relative; width:820px; height:500px }
        [data-app-shell-surface-backing] { position:absolute;inset:0;pointer-events:none }
        main { position:relative;isolation:isolate;height:100%;border-left:1px solid transparent }
        #list-frame { height:100%;padding-top:8px;display:flex;flex-direction:column }
        [data-app-shell-inline-page-header] { height:100%;flex:1;overflow:auto;scrollbar-gutter:stable;
          scrollbar-color:rgb(26 28 31 / 35%) transparent;scrollbar-width:thin }
        [data-sticky] { height:145px }
        button { margin:24px;width:100px;height:40px }
        #results { margin-inline:auto;height:2100px;background:repeating-linear-gradient(black 0 4px,white 4px 8px) }
        header { position:absolute;inset:0 0 auto;height:46px }
        .thread-scroll-container { height:100%;overflow:auto }
        #fade { background-image:var(--app-shell-content-fade); height:80px; color:var(--color-surface) }
        main { --composer-radius:24px; --radius-full:999px; --color-surface-elevated-secondary:var(--color-surface);
          --composer-layout-surface-background:var(--color-surface) }
        [data-composer-trailing-controls] { background-color:var(--composer-layout-surface-background) }
        [data-composer-trailing-controls] button { background:rgb(77, 77, 77); margin:0; height:28px; width:28px }
        #maps form { width:400px; padding:10px }
        #maps [contenteditable] { height:52px }
        #multiline [contenteditable] { height:104px }
      </style>
      <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
        <div data-app-shell-workspace>
          ${shell('old', '')}${shell('list', list)}${shell('chat', chat)}${shell('dot', messaging)}
          ${shell('maps', maps)}
        </div>
      </div>`);
    // The portrait and gradient may be portaled next to the message list.
    if (dot) {
      await page.addStyleTag({content:dot.style});
      await page.locator('#fade').evaluate((el,name) => el.classList.add(name), dot.name);
    } else await page.addStyleTag({content:'.text-surface { --app-shell-content-fade:linear-gradient(currentColor, transparent) }'});
    if (composer) {
      if (composer.style !== dot?.style) await page.addStyleTag({content:composer.style});
      await page.evaluate(c => {
        for (const form of document.querySelectorAll('#maps form')) {
          const home = form.dataset.composerPlacement === 'home';
          const wrap = form.firstElementChild;
          wrap.classList.add(c.ComposerLayoutRoot);
          wrap.firstElementChild.classList.add(c.ComposerLayoutBody);
          if (home) {
            wrap.classList.add(c.HomeComposer);
            wrap.firstElementChild.classList.add(c.ComposerSurface, c.HomeDefaultSurface);
          } else wrap.classList.add(c.ComposerSurface, c.DefaultSurface);
        }
      }, composer.layout);
    } else await page.addStyleTag({content:`
      #maps [data-composer-body][data-composer-layout=multiline] { border-radius:var(--composer-radius) }
      #maps [data-composer-layout=single-line]:is([data-composer-body],#floating > div) { border-radius:var(--radius-full) }
    `});
    if (inline) {
      await page.evaluate(classes => {
        ['#page','#body','[data-sticky]'].forEach((s,i) => document.querySelector(s).classList.add(classes[i]));
      }, inline.classes);
      await page.addStyleTag({content:inline.style});
    } else await page.addStyleTag({content:`
      #page { display:contents }
      [data-sticky] { position:sticky;top:0;z-index:30;border-bottom-width:1px;border-bottom-style:solid }
      [data-sticky]::before { content:"";position:absolute;inset:0;background:var(--color-surface);z-index:-1 }
    `});
    const failures = await page.evaluate(async ({js,theme}) => {
      const failures = [];
      const check = (ok, message) => { if (!ok) failures.push(theme + ' ' + message); };
      const get = s => document.querySelector(s);
      const list = get('#list'), chat = get('#chat'), dot = get('#dot'), maps = get('#maps'), head = get('[data-sticky]');
      const results = get('#results'), scroller = get('[data-app-shell-inline-page-header]');
      const surface = '[data-app-shell-surface-backing]';
      const band = '[data-aero-conversation-header]';
      const settle = async () => {
        for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
      };
      const geometry = () => [scroller.getBoundingClientRect().bottom, scroller.scrollHeight - scroller.clientHeight,
        ...[head,results].flatMap(el => {
          const r = el.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height];
        })];
      const before = geometry();
      const inputs = [...maps.querySelectorAll('[data-composer-body]')];
      const radius = el => getComputedStyle(el).borderTopLeftRadius;
      const native = inputs.map(el => radius(el.hasAttribute('data-composer-layout') ? el : el.parentElement));
      const opts = ['balanced',10,50,true,true,false,false,true,false,true,true,true];
      const install = new Function('aeroSettings','windowSignature','location',js);
      const apply = () => install(opts,opts.join('/'),{origin:'app://-',pathname:'/index.html'});
      apply();
      await settle();
      const after = geometry();
      check(after.every((x,i) => Math.abs(x - before[i]) < 1), 'page geometry changed ' + [before,after]);
      check(get('#list ' + surface).hasAttribute('data-aero-page-band') && !get('#old ' + band),
        'cached page hid the active list header');
      for (const [media,height] of [['',145],['canvas',85],['webview',85],['img',77]]) {
        head.style.height = height + 'px';
        results.style.maxWidth = media ? '768px' : '100%';
        results.replaceChildren(...(media ? [document.createElement(media)] : []));
        scroller.scrollTop += 300;
        await settle();
        const rect = head.getBoundingClientRect();
        const mask = get('[result="headerMask"]');
        const label = media || 'list';
        check(mask && results.style.filter.includes('url(') &&
          Math.abs(results.getBoundingClientRect().top +
            (+mask.getAttribute('y') + +mask.getAttribute('height')) * results.currentCSSZoom - rect.bottom) < 1,
          label + ' missing or misaligned blur after scrolling');
        const button = head.querySelector('button').getBoundingClientRect();
        check(document.elementFromPoint(button.left+8,button.top+8) === head.querySelector('button') &&
          getComputedStyle(head).filter === 'none', label + ' blocked or blurred header controls');
      }
      const switchTo = async active => {
        for (const el of [list,chat,dot,maps]) el.dataset.appShellActivePage = String(active === el);
        await settle();
      };
      await switchTo(chat);
      const chatBand = chat.querySelector(band);
      check(Math.abs(chatBand?.getBoundingClientRect().height - 46 * chat.currentCSSZoom) < 1 &&
        !list.querySelector(band) && !results.style.filter, 'header did not follow cached chat');
      check(!get('[hidden] [data-aero-transcript-clearance]') && !!chat.querySelector('main > .thread-scroll-container [data-aero-transcript-clearance]'),
        'hidden transcript claimed the active chat header');
      await switchTo(dot);
      check(getComputedStyle(get('#fade')).backgroundImage === 'none',
        'Dot still paints a solid gradient over the translucent header');
      await switchTo(maps);
      for (const [i,el] of inputs.entries()) {
        const name = 'Maps ' + el.closest('form').id + ' composer';
        const editor = el.firstElementChild;
        const rounded = () => parseFloat(native[i]) > 0 && radius(el) === native[i];
        const height = el.offsetHeight;
        const initial = getComputedStyle(el).backgroundColor;
        const controls = el.querySelector('[data-composer-trailing-controls]');
        const clear = () => getComputedStyle(controls).backgroundColor === 'rgba(0, 0, 0, 0)' &&
          getComputedStyle(controls.querySelector('button')).backgroundColor === 'rgb(77, 77, 77)';
        check(clear(), name + ' trailing controls retain a solid strip or lost the send button');
        check(rounded(), name + ' expected radius ' + native[i] + ', got ' + radius(el));
        editor.focus();
        await settle();
        check(document.activeElement === editor && rounded() && el.offsetHeight === height &&
          initial !== getComputedStyle(el).backgroundColor, name + ' lost focus styling or changed shape');
        check(clear(), name + ' focused trailing controls changed');
        if (!el.closest('[data-map-transition]'))
          check(getComputedStyle(el).backdropFilter === 'none', name + ' blurs an empty background');
        editor.blur();
      }
      await switchTo(list);
      check(!!list.querySelector(band) && !chat.querySelector(band) && !!results.style.filter,
        'header did not return to the cached list');
      // Single-row pages should have no overlap filter or phantom scroll range.
      results.replaceChildren();
      results.style.height = '48px';
      scroller.scrollTop = 0;
      await settle();
      check(scroller.scrollHeight === scroller.clientHeight && !results.style.filter,
        'short page gained a scrollbar or retained a blur mask');
      head.style.height = '145px';
      scroller.style.scrollbarGutter = 'stable both-edges';
      results.style.height = '1800px';
      scroller.scrollTop = 440;
      opts[5] = opts[6] = true; // Auto-hide and larger bars, after checking stock layout.
      apply();
      await settle();
      return failures;
    }, {js,theme});
    const gap = await dividerGaps(page);
    if (gap) failures.push(theme + ' ' + gap);
    await inlineDashboard(page, input('pinned-home','home','single-line'), theme, failures);
    for (const rename of [false, true]) {
      const [inside, outside] = await mapContrast(page, rename);
      if (inside > 20 || outside < 230)
        failures.push(theme + ' stripe contrast under and outside the floating ' +
          (rename ? 'unnamed panel' : 'Maps composer') + ' ' + [inside, outside]);
    }
    const clean = await page.evaluate(() => {
      document.dispatchEvent(new Event('windhawk-untinted-aero-release'));
      return !document.querySelector('[data-aero-conversation-header],[data-aero-page-band],[data-aero-space-sticky-header]') &&
        !document.querySelector('#results').style.filter;
    });
    if (!clean) failures.push(theme + ' header cleanup failed');
    return failures;
  } finally {
    await page.close();
  }
}

module.exports = activePages;
