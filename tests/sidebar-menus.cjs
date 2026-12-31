// Run with Node.js, Playwright and Microsoft Edge.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const { js } = require('./mod-source.cjs');

async function checkTint(surface, expected) {
  const alpha = await surface.evaluate(el => {
    const context = document.createElement('canvas').getContext('2d');
    context.fillStyle = getComputedStyle(el).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[3];
  });
  assert(Math.abs(alpha - expected * 255) < 1, 'Unexpected menu alpha ' + alpha);
}

// A striped background should lose contrast only inside the rounded menu union.
async function checkPixels(page, child) {
  await page.locator('#text').evaluate(el => {
    el.style.cssText = 'color:transparent;background:repeating-linear-gradient(90deg,black 0 4px,white 4px 8px)';
  });
  const png = await page.screenshot({ clip: { x:300, y:180, width:500, height:4 } });
  const ranges = await page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return [0, 132, 250, 450].map(x => {
      const values = ctx.getImageData(x, 1, 16, 1).data.filter((_, i) => i % 4 === 0);
      return Math.max(...values) - Math.min(...values);
    });
  }, 'data:image/png;base64,' + png.toString('base64'));
  assert(ranges[0] < 10 && ranges[3] > 80, ranges.join());
  if (child) assert(ranges[1] < 10 && ranges[2] < 10, ranges.join());
  else assert(ranges[2] > 80, ranges.join());
  await page.locator('#text').evaluate(el => el.style.cssText = '');
}

// Recreate the measured destination flyout. Compare hit testing and focus
// with stock. The app's own hover timing is only tested on the desktop.
async function checkDestinations(page, opaque, zoom) {
  const results = [];
  for (const enabled of [false, true]) {
    await page.setContent(`<!doctype html>
      <html data-codex-os="win32" data-codex-window-type="electron">
      <style>
        body { margin:0;zoom:${zoom};--color-surface:white }
        #root { height:460px;display:flex }
        aside { width:349px }
        main { flex:1;background:repeating-linear-gradient(90deg,black 0 4px,white 4px 8px) }
        #trigger { position:absolute;left:8px;top:214px;width:319px;height:30px }
        [data-radix-popper-content-wrapper] { position:fixed;left:331px;top:214px;padding:1px }
        [role=menu] { transform:translateY(-6px);width:172px;height:221px;border-radius:12px;background:white }
        [role=menuitem] { display:block;width:100%;height:40px }
      </style>
      <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
        <aside class="app-shell-left-panel">
          <button id="trigger" aria-haspopup="menu" aria-controls="nav">More</button>
        </aside><main data-app-shell-main-surface></main>
      </div>
      <div hidden data-radix-popper-content-wrapper>
        <div id="nav" data-radix-menu-content role="menu" aria-labelledby="trigger">
          <button data-sidebar-destination role="menuitem">One</button>
          <button data-sidebar-destination role="menuitem">Two</button>
        </div>
      </div>`);
    await page.evaluate(({enabled,opaque,js}) => {
      const trigger = document.querySelector('#trigger'), menu = document.querySelector('#nav');
      function open() {
        menu.parentElement.hidden = false;
        menu.dataset.state = 'open';
        trigger.setAttribute('aria-expanded','true');
        menu.firstElementChild.focus();
      }
      trigger.onpointerenter = trigger.onclick = open;
      menu.onkeydown = e => {
        if (e.key === 'ArrowDown') menu.lastElementChild.focus();
        if (e.key === 'Escape') {
          menu.parentElement.hidden = true;
          menu.dataset.state = 'closed';
          trigger.setAttribute('aria-expanded','false');
          trigger.focus();
        }
      };
      if (enabled) new Function('aeroSettings','windowSignature','location',js)(
        ['balanced',10,50,true,false,false,false,false,opaque,true,true],
        'test', {origin:'app://-',pathname:'/index.html'});
    },{enabled,opaque,js});
    const trigger = page.locator('#trigger'), menu = page.locator('#nav');
    await page.mouse.move(10,10);
    await trigger.hover();
    const bounds = await menu.boundingBox();
    assert(bounds);
    await page.mouse.move(bounds.x + 20, bounds.y + 20, {steps:12});
    assert(await menu.evaluate(el => el.matches(':hover') && el.matches(':focus-within')));
    if (enabled) {
      await checkTint(menu, opaque ? 1 : 0.5);
      assert.equal(await menu.evaluate(el => el.hasAttribute('data-aero-local-blur')), !opaque);
      if (!opaque) {
        const mask = await page.locator('#aero-local-menu-blur feImage').evaluate(el =>
          ['x','y','width','height'].map(a => Number(el.getAttribute(a))));
        assert(mask.every((value, i) => Math.abs(value * zoom - Object.values(bounds)[i]) < 1),
          'Destination menu mask ' + mask);
      }
    }
    await page.keyboard.press('Escape');
    assert(await trigger.evaluate(el => el.matches(':focus')));
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    assert(await menu.evaluate(el => el.lastElementChild.matches(':focus')));
    results.push([bounds, await menu.boundingBox()]);
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
    assert.equal(await page.locator('#aero-local-menu-blur,[data-aero-local-blur]').count(),0);
  }
  assert.deepEqual(results[1],results[0], 'More moved relative to stock');
}

async function check(page, opaque, disableTooltips) {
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
        width:280px; height:250px; border-radius:14px; background:rgba(255,255,255,0.45) }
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
  await page.evaluate(({ js, opaque, disableTooltips }) => {
    document.querySelector('#text').textContent = 'CHAT TEXT '.repeat(150);
    // The resize divider is only needed when collecting layers behind a popup.
    const query = document.querySelectorAll;
    window.layerScans = 0;
    window.submenuScans = 0;
    document.querySelectorAll = function(selector) {
      if (selector === '[role="menu"][data-state="open"]') window.submenuScans++;
      if (selector.includes('.sidebar-resize-handle-line')) window.layerScans++;
      return query.call(this, selector);
    };
    const install = new Function('aeroSettings', 'windowSignature', 'location', js);
    install(['balanced',60,60,disableTooltips,true,true,true,true,opaque,true,true],
      'test', { origin: 'app://-', pathname: '/index.html' });
  }, { js, opaque, disableTooltips });
  const settle = () => page.evaluate(async () => {
    for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
  });
  await settle();
  assert.equal(await page.evaluate(() => window.layerScans), 0, 'Layer scan without a popup');
  const scrollSidebar = async () => {
    await page.locator('aside').evaluate(el => {
      window.submenuScans = 0;
      el.scrollTop = el.scrollTop ? 0 : 40;
    });
    await settle();
    return page.evaluate(() => window.submenuScans);
  };
  await page.locator('aside').evaluate(el => {
    el.style.cssText = 'height:580px;overflow:auto';
    el.insertAdjacentHTML('beforeend', '<div style="height:800px"></div>');
  });
  await settle();
  assert.equal(await scrollSidebar(), 0, 'Idle sidebar scroll scanned for submenus');
  assert.equal(await page.locator('aside').evaluate(el => el.scrollTop), 40);
  await scrollSidebar();
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <diffs-container id="review" class="composer-diff-simple-line"></diffs-container>
      <div data-radix-popper-content-wrapper><div id="pop" data-side="bottom"
        role="dialog" data-state="open"><div role="button">
        <div class="bg-surface-elevated-secondary" style="background:white">File</div>
        <div data-testid="diff-preview-scroll"><diffs-container class="composer-diff-simple-line"></diffs-container></div>
      </div></div></div>`);
    for (const host of document.querySelectorAll('.composer-diff-simple-line'))
      host.attachShadow({mode:'open'}).innerHTML = `
        <style>:host { display:block; --diffs-bg:white; background:var(--diffs-bg) }
          div { background:var(--color-surface) }</style><div>line</div>`;
  });
  await settle();
  await checkTint(page.locator('#pop'), 0.45);
  assert(await page.evaluate(() => window.layerScans > 0), 'Missing popup layer scan');
  await checkTint(page.locator('#pop .bg-surface-elevated-secondary'), 0);
  await checkTint(page.locator('#pop .composer-diff-simple-line div'), 0);
  await checkTint(page.locator('#pop diffs-container'), 0);
  await checkTint(page.locator('#review'), 1);
  await checkTint(page.locator('#review div'), 1);
  assert.equal(await page.locator('#pop[data-aero-local-blur]').count(), 1);
  await checkPixels(page, false);
  await page.locator('#pop').evaluate(el => el.parentElement.remove());
  await settle();
  assert.equal(await page.locator('#aero-local-menu-blur').count(), 0);
  for (const [view, role] of [['simple', 'menu'], ['advanced', 'menu'], ['simple', 'group']]) {
    await page.evaluate(({ view, role }) => {
      document.body.insertAdjacentHTML('beforeend',
        '<div data-radix-popper-content-wrapper><div id="pop" role="' + role +
        '" data-slot="popover-content" data-state="open"><div data-model-picker-view="' + view +
        '"><button>Select model</button>' +
        (view === 'advanced' ? '<div data-model-picker-power-slider>Power</div>' : '') +
        '</div></div></div>');
    }, { view, role });
    await settle();
    const picker = page.locator('#pop');
    await checkTint(picker, opaque ? 1 : 0.2);
    assert.equal(await page.locator('#aero-local-menu-blur').count(), Number(!opaque));
    const snap = () => page.screenshot({ clip: { x:260, y:130, width:140, height:120 } });
    const before = await snap();
    if (!opaque) await checkPixels(page, false);
    await page.locator('.thread-scroll-container').evaluate(el => el.scrollTop = 360);
    await settle();
    assert.equal(await page.locator('.thread-scroll-container').evaluate(el => el.scrollTop), 360);
    if (opaque) assert(before.equals(await snap()), 'Text leaked through ' + view);
    else await checkPixels(page, false);
    await page.locator('.thread-scroll-container').evaluate(el => el.scrollTop = 0);
    await picker.evaluate(el => el.parentElement.remove());
    await settle();
    assert.equal(await page.locator('#aero-local-menu-blur').count(), 0);
  }
  const shields = page.locator('feImage[result=shield]');
  for (const obstacle of [false, true]) {
    const initial = await page.evaluate(obstacle => {
      document.body.insertAdjacentHTML('beforeend', `
        <div data-slot="popover-content" data-state="open"><div style="transform:translateY(8px)">
          <div class="max-h-(--thread-summary-panel-available-height)"
            ${obstacle ? 'data-pip-obstacle="thread-summary-panel-popover"' : ''}>
            <div id="pop" class="group/summary-panel" style="background:white">
              <div class="sticky" style="background:white"></div>
            </div>
          </div>
        </div></div>`);
      const panel = document.querySelector('#pop');
      return [getComputedStyle(panel).backgroundColor, getComputedStyle(panel.firstElementChild).backgroundColor,
        getComputedStyle(panel.parentElement.parentElement).transform];
    }, obstacle);
    await settle();
    const panel = page.locator('#pop');
    await checkTint(panel, 0.2);
    assert.deepEqual(initial, [await panel.evaluate(el => getComputedStyle(el).backgroundColor),
      'rgba(0, 0, 0, 0)', 'none']);
    assert.equal(await panel.evaluate(el => el.hasAttribute('data-aero-local-blur')), true);
    await checkPixels(page, false);
    await panel.evaluate(el => el.closest('[data-slot]').remove());
    await settle();
    assert.equal(await page.locator('#aero-local-menu-blur').count(), 0);
  }
  // A native chat preview is a card, even when ordinary hints are disabled.
  await page.locator('aside').evaluate(sidebar => {
    sidebar.insertAdjacentHTML('beforeend', `
      <div id="thread-row">
        <button data-app-action-sidebar-thread-row>Chat</button>
        <div class="anchorHost-test" popover="manual">
          <div data-anchor-positioning="native" data-placement="right"
               class="surface-test card-test">Chat preview</div>
        </div>
        <div role="tooltip">Hint</div>
      </div>`);
    sidebar.querySelector('[popover]').showPopover();
  });
  await settle();
  assert(await page.locator('#thread-row [data-anchor-positioning]').isVisible());
  assert.equal(await page.locator('#thread-row [role=tooltip]').isVisible(), !disableTooltips);
  await page.locator('#thread-row').evaluate(el => el.remove());
  await settle();
  // A persistent formatting portal can remain open behind a sidebar preview.
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `
    <div data-radix-popper-content-wrapper style="position:fixed;left:280px;top:160px">
      <div data-slot="popover-content" aria-label="Selection" class="select-none">
        <div id="format" role="presentation" class="flex-wrap bg-surface-elevated-secondary"
             style="background:white;width:330px;height:40px;border-radius:12px">
          <button style="width:140px;height:40px;border:none;
            background:repeating-linear-gradient(90deg,black 0 4px,white 4px 8px)"></button>
        </div>
      </div>
    </div>`));
  await settle();
  const bar = page.locator('#format');
  await checkTint(bar, opaque ? 1 : 0.3);
  assert.equal(await bar.evaluate(el => el.hasAttribute('data-aero-local-blur')), !opaque);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `
    <div data-radix-popper-content-wrapper>
      <div id="pop" role="dialog" aria-label="Preview">
        <div role="presentation" class="max-h-[inherit] rounded-[inherit]"></div>
      </div>
    </div>`));
  await settle();
  if (!opaque) await checkPixels(page, true);
  const preview = page.locator('#pop');
  const clipped = () => bar.evaluate(el => getComputedStyle(el).filter !== 'none');
  assert.equal(await clipped(), !opaque);
  await bar.evaluate(el => el.parentElement.parentElement.style.transform = 'translateX(200px)');
  await settle();
  assert.equal(await clipped(), false);
  await bar.evaluate(el => el.parentElement.parentElement.style.transform = '');
  await settle();
  assert.equal(await clipped(), !opaque);
  const [first, last] = disableTooltips ? [preview, bar] : [bar, preview];
  await first.evaluate(el => el.remove());
  await settle();
  assert.equal(await last.evaluate(el => getComputedStyle(el).filter), 'none');
  assert.equal(await last.evaluate(el => el.hasAttribute('data-aero-local-blur')), !opaque);
  await last.evaluate(el => el.remove());
  await settle();
  assert.equal(await page.locator('#aero-local-menu-blur').count(), 0);
  for (const kind of ['project', 'thread', 'artifact', 'unrelated']) {
    await page.evaluate(kind => {
      const label = kind === 'artifact' ? 'aria-labelledby="recent"' : 'aria-label="Preview"';
      const classes = kind === 'project' ? 'overflow-visible' : 'text-sm break-words whitespace-normal text-default';
      const role = kind === 'unrelated' ? 'group' : 'presentation';
      document.body.insertAdjacentHTML('beforeend', `
        <div data-radix-popper-content-wrapper>
          <div id="pop" role="dialog" ${label} data-side="right" data-state="open"
               class="${classes}" style="background:white">
            <div role="${role}" class="max-h-[inherit] rounded-[inherit]">Preview</div>
          </div>
        </div>`);
    }, kind);
    await settle();
    const preview = page.locator('#pop');
    const glass = !opaque && kind !== 'unrelated';
    await checkTint(preview, glass ? 0.2 : 1);
    assert.equal(await preview.evaluate(el => el.hasAttribute('data-aero-local-blur')), glass, kind);
    assert.equal(await page.locator('#aero-local-menu-blur').count(), Number(glass), kind);
    if (glass) await checkPixels(page, false);
    await preview.evaluate(el => el.parentElement.remove());
    await settle();
    assert.equal(await page.locator('#aero-local-menu-blur').count(), 0);
  }
  for (const kind of ['recent', 'right', 'project', 'overflow', 'existing', 'card', 'wrapped', 'other']) {
    await page.evaluate(kind => {
      const menu = document.createElement('div');
      menu.id = 'pop';
      menu.dataset.state = 'open';
      if (['card', 'wrapped'].includes(kind)) {
        menu.id = 'card';
        menu.className = '[--native-hover-card-width:21rem]';
        const host = kind === 'wrapped' ? document.createElement('div') : menu;
        if (host !== menu) {
          host.id = 'anchor';
          host.style.cssText = 'padding:0;border:0;background:transparent;overflow:visible';
          host.append(menu);
        }
        host.popover = 'manual';
        host.setAttribute('role', 'dialog');
        document.querySelector('aside').append(host);
        host.showPopover();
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
    // The same Radix menu is frame-eligible even outside the main sidebar.
    const glass = !opaque;
    assert.equal(await shields.count(), 0, kind);
    assert.equal(await page.locator('#aero-local-menu-blur').count(), Number(glass), kind);
    const surface = page.locator('#pop,#card');
    const blur = await surface.evaluate(el => getComputedStyle(el).backdropFilter);
    if (glass) assert.equal(blur, 'none', kind);
    else if (opaque) assert.equal(blur, 'none', kind);
    const expected = opaque ? 1 : ['card', 'wrapped'].includes(kind) ? 0.2 : 0.3;
    await checkTint(surface, expected);
    if (kind === 'recent') {
      assert.equal(await scrollSidebar(), 0, 'Single menu cannot overlap a submenu');
      await scrollSidebar();
      await surface.evaluate(menu => {
        menu.querySelector('[role=menuitem]').setAttribute('aria-controls', 'child');
        document.body.insertAdjacentHTML('beforeend',
          '<div role="menu" id="child" data-state="open" style="left:430px">Submenu</div>');
      });
      await settle();
      await checkTint(page.locator('#child'), expected);
      assert.equal((await scrollSidebar()) > 0, !opaque, 'Track open glass submenus');
      await scrollSidebar();
    }
    if (glass) {
      await checkPixels(page, kind === 'recent');
      if (['card', 'wrapped'].includes(kind)) {
        await surface.evaluate(el => el.style.transform = 'translateX(120px)');
        await settle();
        assert.equal(await page.locator('#aero-local-menu-blur feImage').getAttribute('x'), '290');
        await surface.evaluate(el => el.closest('[popover]').hidePopover());
        await settle();
        assert.equal(await page.locator('#aero-local-menu-blur').count(), 0);
        // An inline dialog would blur its own contents if filtered with its parent.
        await surface.evaluate(el => el.closest('[popover]').removeAttribute('popover'));
        await settle();
        assert.equal(await page.locator('#aero-local-menu-blur').count(), 0);
        assert(await shields.count() > 0);
      }
    } else {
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
      document.querySelector('#anchor,#pop,#card').remove();
    });
    await settle();
    assert.equal(await page.locator('#root').evaluate(el => el.style.filter), '', kind);
    assert.equal(await shields.count(), 0, 'Stale mask after ' + kind);
    if (kind === 'recent') {
      assert.equal(await scrollSidebar(), 0, 'Submenu tracking survived dismissal');
      await scrollSidebar();
      await page.evaluate(() => { delete document.querySelectorAll; });
    }
  }
  // Opening alongside a sidebar change and closing alone use different mutation batches.
  const released = await page.evaluate(async () => {
    const tick = () => new Promise(requestAnimationFrame);
    const portal = document.createElement('div');
    portal.setAttribute('data-radix-popper-content-wrapper', '');
    portal.innerHTML = '<div class="bg-codex-application-menu" role="menu" data-radix-menubar-content>' +
      '<button role="menuitem"><span class="truncate">Action</span></button></div>';
    const label = portal.querySelector('span');
    const other = document.querySelector('#recent');
    const title = other.textContent;
    other.textContent = 'Updated';
    document.body.append(portal);
    await tick();
    await tick();
    const marked = label.hasAttribute('data-aero-ui-font-text');
    portal.remove();
    await tick();
    await tick();
    other.textContent = title;
    return marked && !label.hasAttribute('data-aero-ui-font-text');
  });
  assert(released, 'Interface font retained a dismissed toolbar menu');
  await settle();
  // A new toolbar entry can use the ordinary Radix path, including a
  // submenu, without the optimized application-menu paint class.
  await page.evaluate(() => {
    document.querySelector('main').insertAdjacentHTML('beforeend', `
      <form id="plain-form" data-composer-placement="home">
        <div id="near" data-composer-body style="position:fixed;left:280px;top:150px;width:200px;height:45px"></div>
        <div id="far" data-composer-body style="position:fixed;left:520px;top:410px;width:150px;height:45px"></div>
      </form>`);
    document.body.insertAdjacentHTML('beforeend', `
      <div role="menu" id="future" data-radix-menubar-content data-state="open"
        aria-labelledby="application-menu-trigger-future"><button id="future-trigger" role="menuitem">A</button></div>`);
  });
  const masked = () => page.locator('#plain-form [data-composer-body]').evaluateAll(
    els => els.map(el => el.style.filter.includes('url(')));
  await settle();
  assert.deepEqual(await masked(), [!opaque,false], 'New toolbar action missed the intersecting composer');
  await page.evaluate(() => {
    document.querySelector('#future').style.top = '360px';
    document.body.insertAdjacentHTML('beforeend',
      '<div role="menu" id="future-child" aria-labelledby="future-trigger" data-state="open">B</div>');
  });
  await settle();
  assert.deepEqual(await masked(), [!opaque,false], 'New submenu missed the intersecting composer');
  await page.locator('#future-child,#future').evaluateAll(els => els.forEach(el => el.remove()));
  await settle();
  assert.deepEqual(await masked(), [false,false], 'Toolbar mask survived dismissal');
  // An action menu can be portaled far from the field. It still belongs
  // to the ChatGPT form, even without a Codex root or an English title.
  await page.locator('#far').evaluate(el => {
    el.innerHTML = '<button id="plain-trigger" aria-controls="plain-popup">A</button>';
    document.body.insertAdjacentHTML('beforeend', '<div id="plain-popup" role="menu" data-state="open" ' +
      'style="top:15px;height:30px"><button role="menuitem">B</button></div>');
  });
  const owned = () => page.locator('#plain-popup').evaluate(el => el.hasAttribute('data-aero-composer-menu'));
  await settle();
  assert.equal(await owned(), !opaque, 'Menu ownership through aria-controls');
  await page.locator('#plain-trigger').evaluate(el => {
    el.removeAttribute('aria-controls');
    document.querySelector('#plain-popup').setAttribute('aria-labelledby',el.id);
  });
  await settle();
  assert.equal(await owned(), !opaque, 'Menu ownership through aria-labelledby');
  await page.locator('#plain-popup').evaluate(el => el.remove());
  await page.locator('#plain-form').evaluate(el => el.remove());
  await settle();
  if (!opaque && !disableTooltips) {
    // A portal may empty itself after mutation delivery but before frame cleanup.
    await page.evaluate(async () => {
      const portal = document.createElement('div');
      portal.innerHTML = '<button><span>Action</span></button>';
      document.body.append(portal);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const label = portal.querySelector('span');
      if (!label.hasAttribute('data-aero-ui-font-text')) throw Error('Expected a marked label');
      window.retiredLabel = new WeakRef(label);
      portal.remove();
      await Promise.resolve();
      portal.replaceChildren();
    });
    await settle();
    const session = await page.context().newCDPSession(page);
    await session.send('HeapProfiler.collectGarbage');
    await session.detach();
    assert(await page.evaluate(() => !window.retiredLabel.deref()), 'Font retained a detached label');
  }
  if (!opaque) {
    // Toolbar-only mutations use a fast path separate from sidebar discovery.
    const toggle = async (id, open) => {
      await page.evaluate(({ id, open }) => {
        if (!open) return document.getElementById(id).remove();
        const el = document.createElement('div');
        el.id = id;
        el.setAttribute('role', 'menu');
        el.dataset.state = 'open';
        if (id === 'bar') el.className = 'bg-codex-application-menu';
        else {
          el.setAttribute('aria-labelledby', 'recent');
          el.style.left = '430px';
        }
        el.textContent = 'Menu';
        document.body.append(el);
      }, { id, open });
      await settle();
    };
    for (const first of ['bar', 'side']) {
      for (const closing of ['bar', 'side']) {
        await toggle(first, true);
        await toggle(first === 'bar' ? 'side' : 'bar', true);
        assert.equal(await page.locator('[data-aero-local-blur]').count(), 2, first + ' first');
        await checkPixels(page, true);
        await toggle(closing, false);
        const remaining = closing === 'bar' ? 'side' : 'bar';
        assert.equal(await page.locator('#' + remaining + '[data-aero-local-blur]').count(), 1);
        const mask = page.locator('#aero-local-menu-blur feImage');
        assert.equal(await mask.getAttribute('x'), remaining === 'bar' ? '170' : '430');
        assert.equal(await mask.getAttribute('width'), '280');
        await toggle(remaining, false);
        assert.equal(await page.locator('#aero-local-menu-blur').count(), 0);
      }
    }
  }
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
    '<div class="bg-codex-application-menu" role="menu" data-state="open" id="bar">File</div>'));
  await settle();
  if (!opaque) await checkPixels(page, false);
  else await checkTint(page.locator('#bar'), 1);
  assert.equal(await page.locator('#aero-local-menu-blur').count(), Number(!opaque));
  await page.locator('#bar').evaluate(el => el.remove());
  await settle();
  assert.equal(await page.locator('#root').evaluate(el => el.style.filter), '');
  // A modal can open before the menu that launched it finishes closing.
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
    '<div id="pop" role="menu" aria-labelledby="recent" data-state="open">Actions</div>'));
  await settle();
  const root = page.locator('#root');
  if (!opaque) {
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
      '<div id="modal" class="codex-dialog" role="dialog" aria-label="Rename" ' +
      'style="position:fixed;top:50px;width:350px;height:100px">Rename</div>'));
    await settle();
    assert.equal(await root.evaluate(el => getComputedStyle(el).filter), 'blur(4px)');
    await page.locator('#modal').evaluate(el => el.remove());
    await settle();
    assert.equal(await page.locator('#aero-local-menu-blur').count(), 1);
    await root.evaluate(el => el.style.setProperty('filter', 'contrast(1.2)', 'important'));
    await page.locator('#pop').evaluate(el => el.remove());
    await settle();
    assert.equal(await root.evaluate(el => el.style.filter), 'contrast(1.2)');
    await root.evaluate(el => el.style.removeProperty('filter'));
  }
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
    '<div class="unified-search-dialog" data-state="open"></div>'));
  await settle();
  const scrollbar = () => page.locator('.thread-scroll-container').evaluate(el => getComputedStyle(el).scrollbarColor);
  assert.equal(await scrollbar(), 'rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)');
  await page.locator('.unified-search-dialog').evaluate(el => el.dataset.state = 'closed');
  await settle();
  assert.equal(await scrollbar(), 'auto');
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
    '<div role="menu" id="picker"><div data-model-picker-view="simple">Pick</div></div>'));
  await settle();
  assert.equal(await page.locator(opaque ? '[data-aero-opaque-picker]' : '#aero-local-menu-blur').count(), 1);
  await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  await settle();
  assert.equal(await root.evaluate(el => el.style.filter), '');
  assert.equal(await page.locator(
    '#aero-local-menu-blur,[data-aero-local-blur],[data-aero-opaque-picker],[data-aero-glass-menu],' +
    '[data-aero-search-open],[data-aero-modal-focus]',
  ).count(), 0);

}

(async () => {
  const browser = await chromium.launch({ channel:'msedge' });
  try {
    for (const opaque of [false, true]) {
      for (const disableTooltips of [true, false]) {
        const page = await browser.newPage({ viewport:{ width:850, height:600 } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await check(page, opaque, disableTooltips);
        await checkDestinations(page, opaque, disableTooltips ? 1 : 1.25);
        assert.deepEqual(errors, []);
        await page.close();
      }
    }
    console.log('PASS model picker scrolling, sidebar menus, submenu, hover card, unrelated menu and opaque mode');
  } finally {
    await browser.close();
  }
})();
