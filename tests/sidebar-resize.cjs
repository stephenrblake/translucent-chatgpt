// Run with Node.js, Playwright and Microsoft Edge.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const { js, version } = require('./mod-source.cjs');

async function layout(page, nested) {
  const editor = `<div data-composer-surface-variant="chat" id="editor"
    ${nested ? 'data-thread-scroll-footer' : ''}><div data-composer-body>Message</div></div>`;
  await page.setContent(`<!doctype html>
    <html data-codex-os="win32" data-codex-window-type="electron">
    <style>
      body { margin:0 }
      #root {
        display:flex;
        --app-shell-animated-left-panel-width:210px;
        --app-shell-left-panel-width:var(--app-shell-animated-left-panel-width);
      }
      aside { width:var(--app-shell-left-panel-width) }
      main { flex:1; min-width:0; position:relative }
      #root[data-app-shell-sidebar-open="true"] main { border-left:1px solid transparent }
      [data-app-shell-surface-backing] { position:absolute; inset:0; pointer-events:none }
      [data-app-shell-main-titlebar] { position:absolute; inset:0 0 auto; height:42px }
      .thread-scroll-container { height:580px; overflow:auto }
      [data-thread-scroll-footer] { top:calc(100% - 130px) }
      #editor { position:${nested ? 'sticky' : 'absolute'}; bottom:30px; left:10%; width:80%; height:100px }
    </style>
    <div id="root" data-app-shell-frame data-app-shell-page-surface="true">
      <div data-app-shell-surface-backing></div>
      <aside class="app-shell-left-panel">Sidebar</aside>
      <main data-app-shell-main-surface>
        <header data-app-shell-main-titlebar></header>
        <div class="thread-scroll-container">
          <div><div data-thread-user-message-navigation-content>
            <div data-message-id="1" style="height:1600px">Chat</div>
          </div></div>
          ${nested ? editor : ''}
        </div>
        ${nested ? '' : editor}
      </main>
    </div>`);
}

async function checkNativeScroll(page, tweaks) {
  await layout(page, true);
  await page.evaluate(async ({ js, version, tweaks }) => {
    const sc = document.querySelector('.thread-scroll-container');
    sc.dataset.mcpAppScrollHost = 'true';
    sc.dataset.threadReading = 'anchored';
    const content = sc.querySelector('[data-thread-user-message-navigation-content]');
    content.innerHTML = '<div data-turn-key style="height:100px"><button>Edited 2 files</button></div>'.repeat(300);
    const row = content.children[51].firstElementChild;
    const layer = content.parentElement;
    const editor = document.querySelector('#editor');
    document.head.appendChild(document.createElement('style')).textContent = `
      .thread-scroll-container > div:has(> [data-thread-user-message-navigation-content]) {
        display:flex; flex-direction:column; min-height:100%; overflow:clip;
      }
      [data-thread-user-message-navigation-content] { flex:1 0 auto }
    `;
    layer.style.setProperty('filter', 'contrast(1.1)', 'important');
    const install = new Function('aeroSettings', 'windowSignature', 'location', js);
    const startMod = () => install(['balanced',60,60,true,true,true,true,true,false,true,tweaks], version,
      { origin: 'app://-', pathname: '/index.html' });
    const settle = async () => {
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
    };
    // A real app filter must survive both startup and release. An explicit
    // "none" lets the mod blur the layer and still tests inline restoration.
    startMod();
    await settle();
    for (const release of [false, true]) {
      if (release) document.dispatchEvent(new Event('windhawk-untinted-aero-release'));
      if (layer.style.filter !== 'contrast(1.1)' || layer.style.getPropertyPriority('filter') !== 'important')
        throw Error('Replaced the app filter');
    }
    layer.style.setProperty('filter', 'none', 'important');
    startMod();
    for (const zoom of [1, 1.25]) {
      document.querySelector('#root').style.zoom = zoom;
      await settle();
      sc.scrollTop = 5000;
      await settle();
      const position = () => row.getBoundingClientRect().top / zoom + sc.scrollTop;
      const start = position();
      const initialClip = content.getAttribute('data-aero-paint-rect');
      for (const dy of [13, 19, -25, -10]) {
        // ChatGPT reads the passage in the same task as its scroll correction.
        sc.scrollTop += dy;
        if (Math.abs(position() - start) > 1) throw Error('Stale passage position');
        await settle();
        if (Math.abs(position() - start) > 1) throw Error('Passage drift after scroll');
        if (content.getAttribute('data-aero-paint-rect') !== initialClip)
          throw Error('Repainted the input clip on a small scroll');
      }
      const zone = document.querySelector('filter[id^="aero-transcript-blur-"] feImage[result="zone"]');
      const checkFade = (length = 40) => {
        const mask = layer.style.getPropertyValue('--aero-transcript-mask');
        const edge = parseFloat(mask.split('transparent ').pop());
        const expected = tweaks
          ? (editor.getBoundingClientRect().top - layer.getBoundingClientRect().top) / zoom
          : sc.scrollTop + sc.clientHeight;
        const start = parseFloat(mask.split('black ').pop());
        if (mask.match(/linear-gradient/g)?.length !== 1 || !(Math.abs(edge - expected) < 1.1) ||
            !(Math.abs(edge - start - length) < 1.1))
          throw Error('Misplaced transcript fade at zoom ' + zoom + ' / ' + mask);
        if (tweaks ? zone.getAttribute('width') !== '0'
                   : Math.abs(Number(zone.getAttribute('y')) - sc.scrollTop) > 1)
          throw Error('Unexpected composer blur at zoom ' + zoom);
      };
      checkFade();
      if (getComputedStyle(row).getPropertyValue('--aero-transcript-mask').trim() !== 'none')
        throw Error('Moving mask inherited by messages');
      for (const key of ['--aero-scrollbar-start', '--aero-transcript-header-top', '--aero-transcript-top-padding'])
        if (getComputedStyle(row).getPropertyValue(key)) throw Error('Message inherited ' + key);
      // Replace a turn during native scrolling. The fade must follow even
      // when the scroll height is unchanged and no resize would fire.
      sc.addEventListener('scroll', () => {
        content.lastElementChild.replaceWith(content.lastElementChild.cloneNode(true));
      }, { once: true });
      sc.scrollTop += 100;
      await settle();
      checkFade();
      if (Math.abs(position() - start) > 1) throw Error('Turn replacement moved the passage');
      const range = sc.scrollHeight;
      for (const dy of [90, 100, -110, -80, 14000, -14000]) {
        sc.scrollTop += dy;
        await new Promise(requestAnimationFrame);
        if (Math.abs(position() - start) > 1 || sc.scrollHeight !== range)
          throw Error('Fast reversal moved the passage or changed the scroll range');
        const box = sc.getBoundingClientRect();
        if (tweaks) {
          const [top,, bottom] = content.getAttribute('data-aero-paint-rect').split(' ').map(parseFloat);
          const origin = content.getBoundingClientRect().top;
          if (!(origin + top * zoom <= box.top - box.height + 1 &&
                origin + bottom * zoom >= box.bottom + box.height - 1))
            throw Error('Missing overscan after a jump');
        }
        if (!document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
            ?.closest('[data-turn-key]')) throw Error('Visible turn clipped after a jump');
        if (!getComputedStyle(layer).filter.includes('aero-transcript-blur-'))
          throw Error('Scrolling lost the header blur');
      }
      if ((getComputedStyle(content).clipPath !== 'none') !== tweaks)
        throw Error('Unexpected clipping of the blur input');
      const tail = content.lastElementChild.appendChild(document.createTextNode(''));
      for (let i = 0; i < 4; i++) {
        tail.appendData(' word');
        await new Promise(requestAnimationFrame);
      }
      if (Math.abs(position() - start) > 1) throw Error('Streaming moved the passage');
      checkFade();
      if (tweaks) {
        editor.style.height = '150px';
        editor.style.top = 'calc(100% - 180px)';
        await settle();
        checkFade();
        for (const remaining of [20, 0]) {
          sc.scrollTop = sc.scrollHeight - sc.clientHeight - remaining;
          await settle();
          checkFade(remaining);
        }
        editor.style.removeProperty('height');
        editor.style.removeProperty('top');
      }
    }
    // The desktop sidebar reveals its fixed inner column through a moving
    // viewport. Its page flag changes before the animation finishes.
    const shell = sc.closest('[data-app-shell-frame]');
    const rail = shell.querySelector('aside');
    rail.style.cssText = 'display:flex; min-width:0';
    rail.innerHTML = '<div style="overflow:hidden"><div style="width:200px;min-width:200px"></div></div>';
    const resize = async (width, requestedOpen = width > 0, checkFirst = false) => {
      if (shell.dataset.appShellSidebarOpen !== String(requestedOpen))
        shell.dataset.appShellSidebarOpen = String(requestedOpen);
      if (shell.dataset.appShellPageSidebar !== String(width > 20))
        shell.dataset.appShellPageSidebar = String(width > 20);
      rail.style.width = width + 'px';
      // Run after the toggle's mutations but before the next animation frame.
      await Promise.resolve();
      const first = checkFirst && content.getBoundingClientRect().width;
      await settle();
      if (getComputedStyle(layer).display !== (tweaks ? 'grid' : 'flex'))
        throw Error('Sidebar motion switched transcript layout');
      const current = content.getBoundingClientRect().width;
      if (checkFirst && Math.abs(first - current) > 1)
        throw Error('Transcript rewrapped after the first animated width');
      return current;
    };
    const closed = await resize(0);
    const opening = await resize(10, true, true);
    const halfway = await resize(104.5);
    const open = await resize(200);
    if (tweaks ? Math.max(Math.abs(opening - open), Math.abs(halfway - open)) > 1
               : !(opening > halfway && halfway > open))
      throw Error('Unexpected transcript width during expansion');
    if (layer.hasAttribute('data-aero-sidebar-width')) throw Error('Sidebar sizing survived opening');
    // The requested state can change before the first animated width.
    const closing = await resize(200, false);
    const shrinking = await resize(98.5, false);
    if (tweaks ? Math.abs(closing - shrinking) > 1 : shrinking <= closing)
      throw Error('Unexpected transcript width during collapse');
    for (const width of [18, 10, 1, 0.5]) {
      const remaining = await resize(width, false);
      if (tweaks ? Math.abs(remaining - closing) > 1 : remaining <= shrinking)
        throw Error('Incorrect wrap while closing after the page flag cleared');
    }
    if (await resize(0) !== closed || layer.hasAttribute('data-aero-sidebar-width'))
      throw Error('Sidebar sizing survived closing');
    await resize(200);
    await resize(75, false, true);
    await resize(15, false);
    if (await resize(200) !== open || layer.hasAttribute('data-aero-sidebar-width'))
      throw Error('Reversing near the end of a close left a stale wrap');
    await resize(130, false);
    sc.setAttribute('data-thread-native-reading-passage', '');
    if (await resize(105, false) <= open || layer.hasAttribute('data-aero-sidebar-width'))
      throw Error('Did not return sizing to the native passage during collapse');
    if (await resize(90) <= open || layer.hasAttribute('data-aero-sidebar-width') ||
        await resize(60, false) <= open || layer.hasAttribute('data-aero-sidebar-width'))
      throw Error('Changed native passage layout');
    sc.removeAttribute('data-thread-native-reading-passage');
    await resize(0);
    await resize(70);
    if (await resize(0) !== closed) throw Error('Interrupted expansion changed the chat width');
    await resize(70);
    await resize(45, false);
    if (await resize(200) !== open || layer.hasAttribute('data-aero-sidebar-width'))
      throw Error('Reopening during collapse changed the chat width');
    // Motion reaches zero even when a minimum width leaves a visible rail.
    rail.style.minWidth='0.5px';
    await resize(90, false);
    await resize(12, false);
    if (tweaks && !layer.hasAttribute('data-aero-sidebar-width')) throw Error('Missing slide width');
    shell.style.setProperty('--app-shell-animated-left-panel-width','0px');
    const residual = await resize(0);
    if (layer.hasAttribute('data-aero-sidebar-width') || Math.abs(residual - closed)>1)
      throw Error('A residual sidebar edge kept the transcript narrowed');
    rail.style.minWidth='0';
    shell.style.removeProperty('--app-shell-animated-left-panel-width');
    await resize(200);
    // A CSS-sized rail can also finish at a nonzero width.
    await resize(90, false);
    await resize(12, false);
    if (tweaks && !layer.hasAttribute('data-aero-sidebar-width')) throw Error('Missing CSS slide width');
    rail.dispatchEvent(new TransitionEvent('transitionend', {bubbles:true,propertyName:'width'}));
    await settle();
    if (layer.hasAttribute('data-aero-sidebar-width'))
      throw Error('A completed width transition kept the transcript narrowed');
    await resize(200);
    sc.style.height='36px';
    await settle();
    if (layer.hasAttribute('data-aero-fallback-mask')) throw Error('Short layout retained its mask');
    shell.dataset.appShellSidebarOpen='false';
    rail.style.width='70px';
    await Promise.resolve();
    if (layer.hasAttribute('data-aero-sidebar-width'))
      throw Error('The sidebar toggle sized a transcript with no mask');
    await settle();
    sc.style.removeProperty('height');
    await resize(200);
    if (layer.hasAttribute('data-aero-sidebar-width')) throw Error('Stale width after restoring height');
    // In a short thread the first row fills the space above the footer spacer.
    editor.style.position = 'absolute';
    content.replaceChildren(row);
    const spacer = layer.appendChild(document.createElement('div'));
    spacer.style.cssText = 'height:130px; flex-shrink:0; margin-top:auto';
    await resize(0);
    const box = spacer.getBoundingClientRect();
    if (Math.abs(box.top - content.getBoundingClientRect().bottom) > 1 ||
        Math.abs(box.bottom - sc.getBoundingClientRect().bottom) > 1 || sc.scrollHeight !== sc.clientHeight)
      throw Error('Short transcript displaced the footer spacer');
    await resize(200);
    await resize(70, false);
    document.dispatchEvent(new Event('windhawk-untinted-aero-release'));
    if (layer.style.filter !== 'none' || layer.style.getPropertyPriority('filter') !== 'important')
      throw Error('Release lost the original filter');
    if (getComputedStyle(layer).display !== 'flex' || layer.hasAttribute('data-aero-sidebar-width') ||
        content.hasAttribute('data-aero-paint-rect') || getComputedStyle(content).clipPath !== 'none' ||
        layer.style.getPropertyValue('--aero-transcript-mask') ||
        sc.querySelector('[data-aero-fallback-mask]')) throw Error('Native mask survived release');
  }, { js, version, tweaks });
}

async function check(page, nested) {
  await layout(page, nested);
  const samples = await page.evaluate(async ({ js, version, nested }) => {
    const probe = { scans: 0, headers: 0 };
    const install = new Function('aeroSettings', 'windowSignature', 'location', 'probe',
      js.replace('scrollMasks.clear();', 'probe.scans++; scrollMasks.clear();')
        .replace('const frame = visibleSurface(document, frameSelector)',
          'probe.headers++; $&'));
    const settings = ['balanced', 60, 60, true, true, true, true, true, false, true, true];
    const apply = () => install(settings, version + '/' + settings.join('/'),
      { origin: 'app://-', pathname: '/index.html' }, probe);
    apply();
    const frame = () => new Promise(requestAnimationFrame);
    for (let i = 0; i < 6; i++) await frame();
    const zone = document.querySelector('filter[id^="aero-transcript-blur-"] feImage[result="zone"]');
    const editor = document.querySelector('#editor');
    const samples = [];
    const root = document.querySelector('#root');
    const message = document.querySelector('[data-message-id]');
    const widths = el => ['--app-shell-animated-left-panel-width', '--app-shell-left-panel-width']
      .map(name => getComputedStyle(el).getPropertyValue(name).trim());
    // A full scan scheduled by ResizeObserver would be one frame late.
    if (!probe.headers) throw Error('Header discovery probe missing');
    probe.headers = 0;
    for (const width of [140, 70, 0, 70, 140, 210]) {
      root.style.setProperty('--app-shell-animated-left-panel-width', width + 'px');
      await frame();
      if (widths(message).some(Boolean) || widths(editor).some(value => value !== width + 'px'))
        throw Error('Sidebar width isolation escaped the transcript or failed');
      samples.push([Number(zone.getAttribute('width')), editor.getBoundingClientRect().width]);
    }
    // The current shell changes the inline width and adds a border at the
    // start of expansion. The header must cover it without restyling messages.
    const pane = document.querySelector('main');
    const header = pane.querySelector('[data-aero-conversation-header]');
    for (const width of [0, 70, 140, 210, 0, 210]) {
      root.dataset.appShellSidebarOpen = String(width > 0);
      document.querySelector('aside').style.width = width + 'px';
      for (let i = 0; i < 3; i++) await frame();
      const rect = header.getBoundingClientRect();
      if (rect.left !== pane.getBoundingClientRect().left || rect.height !== 42)
        throw Error('Header missed the sidebar edge at width ' + width);
      for (const property of ['left', 'right', 'height', 'corner', 'radii'])
        if (getComputedStyle(message).getPropertyValue('--aero-header-' + property))
          throw Error('Message inherited header ' + property);
    }
    if (probe.headers) throw Error('Resize rediscovered the chat header ' + probe.headers + ' times');
    // Replace the toolbar while a resize is pending. Discovery must win and
    // the replacement must remain observed on subsequent height changes.
    const toolbar = pane.querySelector('header');
    const replacement = toolbar.cloneNode();
    document.querySelector('aside').style.width = '160px';
    await frame();
    toolbar.replaceWith(replacement);
    for (const height of [50, 42]) {
      replacement.style.height = height + 'px';
      for (let i = 0; i < 3; i++) await frame();
      const current = pane.querySelector('[data-aero-conversation-header]');
      if (!probe.headers || current?.getBoundingClientRect().height !== height)
        throw Error('Header did not follow the new toolbar');
      if (nested && !getComputedStyle(message.closest('[data-aero-glass-layer]')).maskImage.includes(height + 'px'))
        throw Error('Pinned fade did not follow the new toolbar');
    }
    if (nested) {
      if (!message.closest('[data-aero-glass-layer]')) throw Error('Nested transcript not pinned');
      const sc = document.querySelector('.thread-scroll-container');
      const content = message.closest('[data-thread-user-message-navigation-content]');
      const motion = () => content.getAnimations().find(a => a.timeline?.source === sc);
      const initial = motion();
      if (!initial) throw Error('Transcript scroll timeline missing');
      const range = () => motion().rangeEnd?.offset?.value;
      const initialRange = range();
      if (!(initialRange > sc.scrollHeight - sc.clientHeight))
        throw Error('Expected a pixel range with room for reflow');
      async function checkPosition(top) {
        sc.scrollTop = top;
        for (let i = 0; i < 3; i++) await frame();
        const y = new DOMMatrix(getComputedStyle(content).transform).m42;
        if (Math.abs(y + sc.scrollTop) > 1)
          throw Error('Pinned transcript drifted at ' + sc.scrollTop + ' by ' + (y + sc.scrollTop));
      }
      const rail = document.querySelector('aside');
      const turn = document.createElement('div');
      turn.setAttribute('data-turn-transcript', '');
      turn.innerHTML = '<span data-activity-icon-slot></span><span data-activity-text-slot></span>' +
        '<div data-live-response-surface><p>Reply</p></div>';
      message.after(turn);
      const [icon, label, response] = turn.children;
      await new Promise(resolve => setTimeout(resolve, 150));
      if (!probe.scans || !zone.isConnected) throw Error('Missing overlap probe or filter');
      sc.scrollTop = sc.scrollHeight;
      const before = sc.scrollHeight;
      probe.scans = 0;
      for (let i = 0; i < 8; i++) {
        icon.innerHTML = '<span aria-hidden="true"><svg><path/></svg></span>';
        label.innerHTML = '<span class="label">Working</span>';
        response.firstChild.insertAdjacentHTML('beforeend', '<br><strong>New line</strong>');
        await frame();
      }
      await frame();
      await frame();
      if (sc.scrollHeight <= before || Math.abs(sc.scrollHeight - sc.clientHeight - sc.scrollTop) > 1)
        throw Error('Streaming did not grow the pinned range or follow the reply');
      if (probe.scans) throw Error('Streaming rediscovered surfaces ' + probe.scans + ' times');
      if (motion() !== initial || range() !== initialRange)
        throw Error('Small reply growth replaced the scroll animation or changed its range');
      // Even the first pixel of upward movement must release bottom follow.
      sc.scrollTop -= 1;
      const reading = sc.scrollTop;
      response.firstChild.insertAdjacentHTML('beforeend', '<br>More text');
      for (let i = 0; i < 4; i++) await frame();
      if (sc.scrollTop !== reading) throw Error('Streaming reversed an upward scroll');
      icon.innerHTML = '<span><button>Action</button></span>';
      response.firstChild.append(' more');
      await frame();
      await frame();
      if (!probe.scans) throw Error('A mixed batch hid an interactive change');
      turn.remove();
      await frame();
      await frame();
      for (const zoom of [1, 1.25]) {
        root.style.zoom = zoom;
        const earlier = document.createElement('div');
        earlier.dataset.messageId = 'earlier';
        earlier.style.height = '100px';
        message.before(earlier);
        const settle = async () => { for (let i = 0; i < 6; i++) await frame(); };
        await settle();
        sc.scrollTop = 500;
        await settle();
        const y = message.getBoundingClientRect().top;
        for (const height of [230, 100]) {
          earlier.style.height = height + 'px';
          await settle();
          if (Math.abs(message.getBoundingClientRect().top - y) > 1)
            throw Error('Older message resize displaced the reader at zoom ' + zoom);
        }
        // The app can compensate for a size change in the same task.
        earlier.style.height = '200px';
        sc.scrollTop += 100;
        await settle();
        if (Math.abs(sc.scrollTop - 600) > 1) throw Error('Applied an app correction twice');
        earlier.remove();
        await settle();
        for (const height of [6500, 1600]) {
          message.style.height = height + 'px';
          for (let i = 0; i < 3; i++) await frame();
          await checkPosition(0);
          await checkPosition(317);
          await checkPosition(sc.scrollHeight);
          if (range() < sc.scrollHeight - sc.clientHeight)
            throw Error('The animation range did not grow with the transcript');
        }
      }
      root.style.removeProperty('zoom');
      const layer = content.parentElement;
      const filter = layer.style.filter;
      for (const bottom of [true, false]) {
        root.style.colorScheme = bottom ? 'light' : 'dark';
        rail.style.width = '0px';
        message.style.height = '1600px';
        for (let i = 0; i < 3; i++) await frame();
        sc.scrollTop = bottom ? sc.scrollHeight : 360;
        root.dataset.appShellPageSidebar = 'false';
        rail.style.width = '70px';
        for (let i = 0; i < 3; i++) await frame();
        if (!content.hasAttribute('data-aero-resize-y') || layer.style.filter !== 'none' ||
            !layer.style.clipPath.startsWith('path(') || motion())
          throw Error('Opening the sidebar did not switch to clipped glass');
        const box = layer.getBoundingClientRect();
        const panel = editor.getBoundingClientRect();
        const hit = (x, y) => document.elementsFromPoint(x, y).includes(layer);
        if (hit(box.left + 50, box.top + 12) ||
            hit(panel.left + panel.width / 2, panel.top + 20) ||
            !hit(box.left + 20, box.top + 100))
          throw Error('Cutouts missed the header, composer or uncovered transcript');
        if (!bottom) {
          await checkPosition(437);
          await checkPosition(360);
        }
        rail.style.width = '210px';
        message.style.height = '1623px';
        if (bottom) sc.scrollTop -= 23;
        for (let i = 0; i < 3; i++) await frame();
        const expected = bottom ? sc.scrollHeight - sc.clientHeight : 360;
        if (Math.abs(sc.scrollTop - expected) > 1) throw Error('Expansion lost the reading position');
        if (bottom) root.dataset.appShellPageSidebar = 'true';
        else root.dataset.appShellSidebarOpen = 'false';
        for (let i = 0; i < 3; i++) await frame();
        if (layer.hasAttribute('data-aero-resizing') || content.hasAttribute('data-aero-resize-y') || layer.style.clipPath ||
            layer.style.filter !== filter || !motion())
          throw Error('Expansion did not restore blur and scroll timeline');
      }
      root.dataset.appShellSidebarOpen = 'true';
      layer.style.setProperty('clip-path', 'inset(3px)', 'important');
      rail.style.width = '175px';
      for (let i = 0; i < 3; i++) await frame();
      if (layer.style.clipPath !== 'inset(3px)' || !motion())
        throw Error('Expansion replaced an existing clip');
      layer.style.removeProperty('clip-path');
      root.dataset.appShellPageSidebar = 'true';
    }
    const examples = document.createElement('section');
    examples.innerHTML = `
      <div class="GreetingRegion-test"><span class="heading-test" style="font-weight:400">Home</span></div>
      <div class="group/showcase"><div class="showcaseEmptyState-test" style="background:red"></div></div>
      <div class="conversation-footer"><div class="transcriptBackdrop-test"><span style="background:red"></span></div></div>
      <div class="clearance-test"><div class="fade-test" style="background:red"></div></div>`;
    pane.append(examples);
    message.innerHTML = '<h1 style="font-weight:400">Transcript</h1>';
    await frame();
    await frame();
    const [home, showcase, footer, clearance] = examples.children;
    if (getComputedStyle(home.firstChild).fontWeight !== '700' ||
        getComputedStyle(message.firstChild).fontWeight !== '400')
      throw Error('Home heading weight leaked into transcript or was lost');
    for (const el of [showcase.firstChild, footer.firstChild.firstChild, clearance.firstChild])
      if (getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)')
        throw Error('Component paint was not cleared');
    clearance.className = 'other';
    await frame();
    await frame();
    if (getComputedStyle(clearance.firstChild).backgroundColor !== 'rgb(255, 0, 0)')
      throw Error('Recycled component retained clearance styling');
    settings[10] = false;
    apply();
    if (widths(message).some(value => value !== '210px')) throw Error('Performance toggle left widths isolated');
    async function beginExpansion() {
      const rail = document.querySelector('aside');
      rail.style.width = '0px';
      root.dataset.appShellPageSidebar = 'false';
      for (let i = 0; i < 4; i++) await frame();
      rail.style.width = '150px';
      for (let i = 0; i < 3; i++) await frame();
    }
    await beginExpansion();
    if (pane.querySelector('[data-aero-resize-y]')) throw Error('Clipping active with tweaks off');
    settings[10] = true;
    apply();
    await beginExpansion();
    if (nested !== !!pane.querySelector('[data-aero-resize-y]'))
      throw Error('Expected clipping only on the nested transcript');
    document.dispatchEvent(new Event('windhawk-untinted-aero-release'));
    if (pane.querySelector('[data-aero-resizing],[data-aero-resize-y]') || message.parentElement.parentElement.style.clipPath)
      throw Error('Release during expansion left temporary paint');
    if (pane.querySelector('[data-aero-greeting],[data-aero-clearance],[data-aero-transcript-backdrop]'))
      throw Error('Release left component markers');
    if (widths(message).some(value => value !== '210px')) throw Error('Release left widths isolated');
    return samples;
  }, { js, version, nested });
  assert(samples[2][1] > samples[5][1]);
  for (const [mask, editor] of samples) assert(Math.abs(mask - editor) < 2, JSON.stringify(samples));
  assert.equal(await page.locator('filter[id^="aero-transcript-blur-"]').count(), 0);
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    await Promise.all([false, true].map(async nested => {
      const page = await browser.newPage({ viewport: { width: 850, height: 600 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await check(page, nested);
      if (nested) {
        for (const tweaks of [false, true]) await checkNativeScroll(page, tweaks);
      }
      assert.deepEqual(errors, []);
    }));
    console.log('PASS sidebar collapse and expansion in two pages, sibling and nested composers');
  } finally {
    await browser.close();
  }
})();
