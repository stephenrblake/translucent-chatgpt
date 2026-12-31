// Page-wide states must come from markers, not :has() on the page's outer elements.
// Chromium can keep those elements marked until the window reloads, which makes
// small changes in a chat restyle the whole page.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { js } = require('./mod-source.cjs');

const states = {
  'data-aero-search-open': '<div class="unified-search-dialog codex-dialog" role="dialog" data-state="open"></div>',
  'data-aero-pets-open': '<button data-settings-panel-slug="pets" aria-current="page"></button>',
  'data-aero-dot-open': '<div class="messaging-root messaging-embedded"></div>',
  'data-aero-dot-portrait-open': '<div data-aero-dot-portrait></div>',
  'data-aero-project-picker-open': '<button data-chatgpt-project-picker aria-expanded="true"></button>',
  'data-aero-profile-open': '<div data-profile-scroll></div>',
};

// Return rules that put :has() on an outer element and style something inside it.
function outerRules() {
  const outer = [document.documentElement, document.body, ...document.querySelectorAll(
    '[data-app-shell-frame],[data-app-shell-workspace],[data-app-shell-main-surface]')];
  const pairs = { ')': '(', ']': '[' };
  function close(text, open) {
    for (let i = open, depth = 0; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')' && !--depth) return i;
    }
    throw Error('Unbalanced selector ' + text);
  }
  function risky(text) {
    for (let at = text.indexOf(':has('); at >= 0; at = text.indexOf(':has(', at + 1)) {
      let start = at, end = close(text, at + 4) + 1;
      for (const open = []; start > 0; start--) {
        const c = text[start - 1];
        if (pairs[c]) open.push(pairs[c]);
        else if (open.length) { if (c === open.at(-1)) open.pop(); }
        else if (/[\s,>+~(]/.test(c)) break;
      }
      while (end < text.length && !/[\s,>+~)]/.test(text[end]))
        end = text[end] === '(' ? close(text, end) + 1 : end + 1;
      // Only a combinator after this part makes it an ancestor or sibling.
      if (!/^\s*[^\s,)]/.test(text.slice(end))) continue;
      let part = text.slice(start, end);
      for (let i; (i = part.indexOf(':has(')) >= 0;)
        part = part.slice(0, i) + part.slice(close(part, i + 4) + 1);
      if (part && outer.some(element => element.matches(part))) return true;
    }
    return false;
  }
  const found = [];
  let checked = 0;
  (function walk(rules) {
    for (const rule of rules) {
      if (rule.selectorText?.includes(':has(')) {
        checked++;
        if (risky(rule.selectorText)) found.push(rule.selectorText);
      }
      if (rule.cssRules?.length) walk(rule.cssRules);
    }
  })([...document.styleSheets, ...document.adoptedStyleSheets].flatMap(sheet => [...sheet.cssRules]));
  return { checked, found };
}

// Startup styles vanish after the first render. Check them while active,
// including the handoff from the app root to a body-level sibling.
async function checkStartup(page, animated, releaseEarly) {
  await page.setContent(`<!doctype html><html data-codex-window-type="electron" data-codex-os="win32">
    <body><div id="root"><div class="startup-loader"><div class="startup-loader__logo"></div></div>
      <div data-app-shell-frame></div></div><div id="portal"></div></body></html>`);
  await page.evaluate(({js,animated}) => {
    const settings = ['balanced',10,50,true,true,false,false,false,false,true,animated];
    new Function('aeroSettings','windowSignature','location',js)(
      settings, 'startup', {origin:'app://-',pathname:'/index.html'});
  }, {js,animated});
  const opacity = () => page.locator('#root,#portal').evaluateAll(els => els.map(el => getComputedStyle(el).opacity));
  assert.deepEqual(await opacity(), ['1','1']);
  await page.evaluate(animated => {
    const splash = document.querySelector('.startup-loader');
    document.body.append(splash);
    if (animated) splash.setAttribute('aria-hidden','true');
  }, animated);
  const release = () => page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  assert.deepEqual(await opacity(), animated ? ['0','0'] : ['1','1']);
  assert.deepEqual((await page.evaluate(outerRules)).found, [], 'Startup stylesheet marks the entire body');
  if (releaseEarly) await release();
  await page.locator('.startup-loader').evaluate(el => el.remove());
  assert.equal(await page.locator('[data-codex-aero-section="startup"]').count(), 0);
  assert.deepEqual(await opacity(), ['1','1']);
  assert.equal(await page.evaluate(() => document.body.getAnimations().length), Number(animated && !releaseEarly));
  await release();
  assert.equal(await page.evaluate(() => document.body.getAnimations().length), 0);
}

async function check(page, opaque) {
  await page.setContent(`<!doctype html><html data-codex-window-type="electron" data-codex-os="win32"><body>
    <div data-app-shell-frame><div data-app-shell-workspace><main data-app-shell-main-surface>
      <div id="slot"></div>
      <div data-right-panel-composer-overlay-content><input id="panel"></div>
      <div data-pip-obstacle="quick-chat">
        <div id="mini" class="floatingSurface-x bg-surface-elevated-secondary">Chat</div></div>
      <input id="other">
    </main></div></div>`);
  await page.evaluate(({ js, opaque }) => {
    const opts = ['balanced', 10, 50, true, true, true, true, true, opaque, true, true];
    new Function('aeroSettings', 'windowSignature', 'location', js)(
      opts, 'test/' + opts.join('/'), { origin: 'app://-', pathname: '/index.html' });
  }, { js, opaque });
  const settle = () => page.evaluate(async () => {
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
  });
  const on = () => page.evaluate(names => names.filter(name => document.documentElement.hasAttribute(name)),
    [...Object.keys(states), 'data-aero-panel-composer-focus']);
  await settle();

  const { checked, found } = await page.evaluate(outerRules);
  assert.ok(checked > 50, 'Expected the mod to have :has() rules, found ' + checked);
  assert.deepEqual(found, [], 'Use a page state marker instead of :has() on an outer element');

  assert.deepEqual(await on(), []);
  for (const [name, html] of Object.entries(states)) {
    await page.locator('#slot').evaluate((slot, html) => { slot.innerHTML = html; }, html);
    await settle();
    assert.ok((await on()).includes(name), name + ' was not set');
    if (name === 'data-aero-dot-open') {
      // Dot can change presentation without replacing its root or changing classes.
      for (const floating of [true, false]) {
        await page.locator('.messaging-root').evaluate(
          (dot, value) => dot.toggleAttribute('data-floating', value), floating);
        await settle();
        assert.equal((await on()).includes(name), !floating, 'Dot marker did not follow data-floating');
      }
    }
    await page.locator('#slot').evaluate(slot => slot.replaceChildren());
    await settle();
    assert.deepEqual(await on(), [], name + ' was not cleared');
  }

  // The floating chat follows focus in the right panel's composer.
  const fill = () => page.locator('#mini').evaluate(el =>
    getComputedStyle(el).getPropertyValue('--aero-mini-composer-fill').trim());
  assert.equal(await fill(), '25%');
  await page.focus('#panel');
  assert.equal(await fill(), '35%');
  await page.focus('#other');
  assert.equal(await fill(), '25%');
  await page.focus('#panel');
  await page.locator('#panel').evaluate(el => el.remove());
  await settle();
  assert.equal(await fill(), '25%');

  await page.locator('#slot').evaluate((slot, html) => { slot.innerHTML = html; }, Object.values(states).join(''));
  await settle();
  assert.equal((await on()).length, Object.keys(states).length);
  // The shell keeps pages mounted, including open controls, across navigation.
  for (const [attr, value] of [['data-app-shell-active-page', 'false'], ['hidden', '']]) {
    await page.locator('#slot').evaluate((slot, [k,v]) => slot.setAttribute(k,v), [attr,value]);
    await settle();
    assert.deepEqual(await on(), [], 'Cached page still sets window flags via ' + attr);
    await page.locator('#slot').evaluate(slot => slot.after(slot.cloneNode(true)));
    await page.locator('#slot').last().evaluate((slot,k) => slot.removeAttribute(k), attr);
    await settle();
    assert.equal((await on()).length, Object.keys(states).length, 'Cached page hid a later active control');
    await page.locator('#slot').first().evaluate(slot => slot.remove());
    await settle();
  }
  await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  assert.deepEqual(await on(), [], 'Markers remained after the mod was turned off');
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    page.setDefaultTimeout(2500);
    for (const animated of [false,true]) for (const releaseEarly of [false,true])
      await checkStartup(page, animated, releaseEarly);
    for (const opaque of [false, true]) await check(page, opaque);
    console.log('PASS Page states use markers that follow the page and clear on teardown');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
