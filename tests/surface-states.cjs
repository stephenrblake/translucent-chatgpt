// Optional local stylesheet for checking the cascade against the desktop app.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { js } = require('./mod-source.cjs');

async function check(page, dark, scale, opaque) {
  const theme = dark ? 'dark' : 'light';
  const surface = dark ? 'black' : 'white';
  const file = 'data-app-shell-tab-panel-controller role="tabpanel" data-tab-id="spaces-file-test"';
  const shell = 'flex h-full min-h-0 flex-col bg-background-artifact-preview';
  const panel = 'relative flex h-full min-h-0 flex-col bg-surface';
  const preview = 'border border-default bg-surface justify-between max-w-full px-3';
  const table = '<table><thead class="sticky top-0 border-b border-default bg-surface"><tr><th scope="col">Title</th></tr></thead></table>';
  await page.setContent(`<!doctype html><html data-codex-window-type="electron" data-codex-os="win32"
    class="${theme}" data-theme="${theme}"><style>
    :root {color-scheme:${theme}; --color-surface:${surface}; --color-background-artifact-preview:gray}
    body {zoom:${scale}}
    .bg-surface {background-color:var(--color-surface)}
    .bg-background-artifact-preview {background-color:gray}
    .bg-white {background-color:white}
    .codex-dialog {position:fixed;top:10px;left:10px;width:320px;min-height:120px}
    </style><div data-app-shell-frame>
    <main data-app-shell-main-surface>
      <div data-settings-panel>
        <div data-settings-search-root>
          <div class="flex-1 scrollbar-stable overflow-y-auto">
            <div id="card" class="bg-surface px-panel">Card</div>
          </div>
          <div id="footer" class="flex flex-wrap items-center justify-end gap-2 bg-surface px-panel py-3">
            <div class="mx-auto w-full max-w-3xl"><div class="bg-surface" id="control">Control</div></div>
          </div>
        </div>
        <section><div>Plan</div><div><div id="plan" class="rounded-2xl ring-inset bg-surface">
          <progress max="100"></progress></div></div></section>
        <section><div>Plan</div><aside></aside><div><div>
          <div id="relocated" class="rounded-2xl ring-inset bg-surface"><span role="progressbar"></span></div>
          <div id="nonmeter" class="rounded-2xl ring-inset bg-surface"></div>
        </div></div></section>
        <section><div data-settings-search-entry="usage-limit-resets"></div>
          <div id="resets" class="bg-surface" role="tabpanel">Resets</div></section>
        <button id="theme" class="${preview}" aria-haspopup="menu" aria-controls="choices">
          <span style="background:tomato">Preview</span></button>
        <div class="sticky bg-surface after:from-surface" id="heading">Appearance</div>
        <div data-settings-search-entry="git-commit-instructions"><textarea>Text</textarea></div>
      </div>
      <div ${file} aria-label="sample.pdf"><div class="${panel}" id="file">
        <section class="${shell}" id="failure">Retry</section>
      </div></div>
      <div data-space-browse><div data-app-shell-inline-page-header>
        <div data-library-item><span data-library-item-icon class="bg-surface">Icon</span></div>
        <div class="bg-surface min-h-full w-full flex-1 flex-col" id="directory"></div>
      </div></div>
      <div data-app-shell-inline-page-header>
        <div class="bg-surface min-h-full w-full flex-1 flex-col" id="another-directory"></div>
        <div data-page-preview-content><div id="tile" class="bg-surface min-h-full w-full flex-1 flex-col"></div></div>
        <button id="more" class="rounded-full bg-surface border-default" aria-label="Weitere"></button>
        <button id="pressed" class="rounded-full bg-surface border-default" aria-label="B" aria-pressed="true"></button>
      </div>
      <button id="other-action" class="rounded-full bg-surface border-default" aria-label="Outside"></button>
      <button aria-label="Scroll to bottom"><span class="rounded-full bg-surface" id="jump">↓</span></button>
      <button aria-label="Other"><span class="rounded-full bg-surface" id="other-icon">↑</span></button>
      <div id="unrelated" class="${shell}">Other viewer</div>
      <div id="outside">${table}</div>
    </main></div>
    <div id="choices" role="menu" data-state="open" data-radix-menu-content aria-labelledby="theme">
      <div role="menuitemradio" aria-checked="true">Selected</div>
    </div>`);
  if (process.env.APP_CSS) await page.addStyleTag({ path: process.env.APP_CSS });
  await page.evaluate(({js,opaque}) => {
    const opts = ['balanced', 10, 50, false, false, true, true, false, opaque, false, false];
    new Function('aeroSettings','windowSignature','location',js)(
      opts, 'test/' + opts.join('/'), {origin:'app://-',pathname:'/index.html'});
  }, {js,opaque});
  const settle = () => page.evaluate(async () => {
    for(let i=0;i<5;i++) await new Promise(requestAnimationFrame);
  });
  async function tint(selector, fraction) {
    const a = await page.locator(selector).evaluate(el => {
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.fillStyle = getComputedStyle(el).backgroundColor;
      ctx.fillRect(0,0,1,1);
      return ctx.getImageData(0,0,1,1).data[3] / 255;
    });
    assert.ok(Math.abs(a-fraction)<0.01, selector+' '+theme+' expected '+fraction+' got '+a);
  }
  await settle();
  await tint('#plan',.5);
  await tint('#relocated',.5);
  await tint('#nonmeter',1);
  await tint('#another-directory',0);
  await tint('#tile',1);
  await tint('#more',.35);
  await tint('#pressed',1);
  await tint('#other-action',1);
  await tint('#jump',.2);
  await tint('#other-icon',1);
  await tint('#footer',0);
  await tint('#control',1);
  await tint('#card',1);
  await tint('#resets',0);
  await tint('#theme',.35);
  await tint('#theme span',1);
  await tint('#heading',0);
  await tint('textarea',.35);
  await tint('#choices',opaque ? 1 : .35);
  await page.evaluate(() => {
    document.querySelector('#choices').remove();
    document.body.insertAdjacentHTML('beforeend', `
      <div data-radix-popper-content-wrapper>
        <div id="diff" role="dialog" data-state="open" data-side="bottom"
          style="position:fixed;left:20px;top:40px;width:280px;height:120px">
          <div class="bg-surface-elevated-secondary">File</div>
          <div data-testid="diff-preview-scroll"><diffs-container>Line</diffs-container></div>
        </div>
      </div>`);
  });
  await settle();
  await tint('#diff',.45);
  await tint('#diff > div:first-child',0);
  await tint('diffs-container',0);
  await tint('#directory',0);
  await tint('[data-library-item-icon]',1);
  await tint('#unrelated',1);
  await tint('#failure',0);
  await tint('#file',0);
  await page.locator('#failure').evaluate(el => {
    el.classList.add('relative');
    el.innerHTML = '<div class="h-full min-h-0 bg-background-artifact-preview"><div role="status">Loading</div></div>';
  });
  await tint('#failure > div',0);
  await page.locator('#file').evaluate((el,shell) => el.innerHTML =
    '<section class="relative outline-none '+shell+'" aria-label="Document"><div data-testid="artifact-pdf-preview-panel" class="bg-background-artifact-preview"><div data-artifact-pdf-page class="bg-white">Page</div></div></section>',shell);
  await tint('#file section',0);
  await tint('[data-testid="artifact-pdf-preview-panel"]',0);
  await tint('[data-artifact-pdf-page]',1);
  await page.evaluate(table => {
    document.querySelector('#diff').parentElement.remove();
    document.body.insertAdjacentHTML('beforeend','<div class="codex-dialog" role="dialog" data-state="open"><h2>Shared links</h2>'+table+'</div>');
  },table);
  await settle();
  await tint('#outside thead',1);
  await tint('.codex-dialog thead',.8);
  await tint('.codex-dialog',dark ? .4 : .8);
  await page.locator('.codex-dialog').evaluate(el => {
    el.setAttribute('role','alertdialog');
    el.innerHTML='<h2>Confirm</h2><input type="text"><button disabled>Confirm</button>';
  });
  await settle();
  await tint('.codex-dialog input',.25);
  assert.ok(await page.locator('.codex-dialog button').isDisabled());
  const activeSheets = () => page.evaluate(() =>
    [...document.querySelectorAll('style[data-codex-aero-section][media="all"]')]
      .map(el => el.dataset.codexAeroSection).sort());
  assert.deepEqual(await activeSheets(), ['aero-active-preview-backing','aero-settings-pages']);
  await page.evaluate(() => {
    document.querySelector('[data-settings-panel]').removeAttribute('data-settings-panel');
    document.querySelector('[data-app-shell-tab-panel-controller]').remove();
    document.body.insertAdjacentHTML('beforeend', `
      <header data-app-shell-titlebar><div data-control-group style="box-shadow:0 0 4px red">
        <button data-orbit-profile-trigger>Profile</button></div></header>
      <div id="guide" role="dialog" class="bg-coachmark pointer-events-auto">Guide</div>`);
  });
  await settle();
  assert.deepEqual(await activeSheets(), ['aero-dot-controls','aero-guide-callout-glass']);
  await tint('#guide',.2);
  await tint('#footer',1);
  assert.equal(await page.locator('[data-control-group]').evaluate(e => getComputedStyle(e).boxShadow),'none');
  await page.evaluate(() => {
    document.querySelector('#guide').remove();
    document.querySelector('[data-orbit-profile-trigger]').removeAttribute('data-orbit-profile-trigger');
  });
  await settle();
  assert.deepEqual(await activeSheets(), []);
  await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
  await tint('#theme',1);
  await tint('#directory',1);
  assert.equal(await page.locator('[data-aero-glass-dialog]').count(),0);
}

(async () => {
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    const page = await browser.newPage();
    await page.route('**/*',route=>route.abort());
    page.setDefaultTimeout(2500);
    for(const dark of [false,true]) for(const scale of [1,1.25])
      for(const opaque of [false,true]) await check(page,dark,scale,opaque);
    console.log('PASS Settings, dialogs, Space and PDF states in both themes, scales and menu modes');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
