// Read-only UI compatibility check. Run from the repository root with Node,
// Playwright and Edge. No ChatGPT process, account or Windhawk install needed.
//
// node tests/app-ui.cjs
// node tests/app-ui.cjs --json > <private-folder>/before.json
// node tests/app-ui.cjs --baseline <private-folder>/before.json
// node tests/app-ui.cjs --resources <app/resources> --source <mod.wh.cpp>
// node tests/app-ui.cjs --self-test
//
// Exit 1 means a reproduced regression. Exit 2 means unavailable evidence or a
// failed check. REVIEW items need inspection. Use only trusted mod sources.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { js: current, version: currentVersion } = require('./mod-source.cjs');
const activePages = require('./active-pages.cjs');

const backing = 'data-app-shell-surface-backing';
const scroller = 'data-app-shell-inline-page-header';
const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const unique = list => [...new Set(list)].sort();

function installedResources() {
  const folder = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],
    { encoding: 'utf8' }).trim();
  if (!folder) throw Error('ChatGPT package not found. Supply --resources <app/resources>.');
  return path.join(folder, 'app', 'resources');
}

// ASAR stores a Pickle-encoded JSON file table followed by the file bodies.
// Only read text assets. Never run the app's bundles or extract their paths.
function* assets(archive) {
  const fd = fs.openSync(archive, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    function bytes(pos, length) {
      if (!Number.isSafeInteger(pos) || !Number.isSafeInteger(length) ||
          pos < 0 || length < 0 || pos + length > size || length > 64 * 1024 * 1024)
        throw Error('Unexpected ASAR entry bounds');
      const buf = Buffer.alloc(length);
      if (fs.readSync(fd, buf, 0, length, pos) !== length) throw Error('Truncated ASAR');
      return buf;
    }
    const header = bytes(0, 16);
    const offset = 8 + header.readUInt32LE(4);
    const tree = JSON.parse(bytes(16, header.readUInt32LE(12)).toString());
    function* visit(dir) {
      for (const [name, entry] of Object.entries(dir.files)) {
        if (entry.files) yield* visit(entry);
        else if (!entry.unpacked && /\.(js|css|html)$/.test(name))
          yield { name, text: bytes(offset + Number(entry.offset), entry.size).toString() };
      }
    }
    yield* visit(tree);
  } finally {
    fs.closeSync(fd);
  }
}

// Track the mod's own dependencies. A label, old fallback, guard or generated
// attribute may be absent from static files while the feature still works.
function references(js) {
  const refs = new Set();
  for (const [key] of js.matchAll(/\bdata-(?!aero-|wh-|windhawk-|codex-aero-)[a-z][\w-]*/g))
    refs.add(key);
  for (const [, key] of js.matchAll(/\bdataset\.(?!aero|wh)([a-z]\w*)\b/g))
    refs.add('data-' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
  for (const [name] of js.matchAll(/--app-shell-[\w-]+/g)) refs.add(name);
  for (const [, value] of js.matchAll(/\[(?:class|aria-label|data-testid|data-slot|data-settings-panel-slug)[~*^$|]?="([^"$]+)"\]/g))
    if (value.length >= 4) refs.add(value);
  for (const [, name] of js.matchAll(/\.([a-z][\w-]*(?:-[\w-]+)+)/g))
    if (!name.startsWith('aero-') && !name.startsWith('wh-')) refs.add(name);
  return unique(refs);
}

function scan(entries, js) {
  const refs = references(js);
  const missing = new Set(refs);
  const css = [], classes = new Set(), renders = new Set();
  const pageModules = new Set(), dotFades = new Set(), composerModules = new Map();
  let files = 0;
  for (const {name, text} of entries) {
    files++;
    if (name.endsWith('.css')) {
      css.push(text);
      continue;
    }
    for (const ref of missing) if (text.includes(ref)) missing.delete(ref);
    // Page.Header's CSS module is repeated in several entry points.
    if (text.includes('productTopInset')) {
      for (const [, block] of text.matchAll(/\{([^{}]{0,650}\bproductTopInset:["'][\w-]+["'][^{}]{0,650})\}/g)) {
        const names = Object.fromEntries(Array.from(
          block.matchAll(/\b(page|body|shell):["']([\w-]+)["']/g), m => [m[1],m[2]]));
        if (names.page && names.body && names.shell)
          pageModules.add([names.page,names.body,names.shell].join(' '));
      }
    }
    // Resolve the CSS module export, never the generated suffix.
    if (text.includes('overlappingThreadFade'))
      for (const [, name] of text.matchAll(/\boverlappingThreadFade\s*:\s*["']([\w-]+)["']/g))
        dotFades.add(name);
    if (text.includes('HomeDefaultSurface')) {
      for (const [block] of text.matchAll(/\bComposerLayoutRoot\s*:[^{}]{1,12000}/g)) {
        const keys = ['ComposerLayoutRoot','HomeComposer','ComposerSurface','HomeDefaultSurface',
          'DefaultSurface','ComposerLayoutBody'];
        const names = {};
        for (const [, key, value] of block.matchAll(/\b(\w+)\s*:\s*["']([\w-]+)["']/g))
          if (keys.includes(key)) names[key] = value;
        if (keys.every(k => names[k])) composerModules.set(keys.map(k => names[k]).join(' '), names);
      }
    }
    if (text.includes('backing'))
      for (const [, name] of text.matchAll(/\bbacking\s*:\s*["']([\w-]+)["']/g))
        classes.add(name);
    if (text.includes(backing)) {
      for (const [, props] of text.matchAll(/["']data-app-shell-surface-backing["']\s*:\s*[^,]+,\s*className\s*:\s*([^}]{1,400})/g)) {
        const expression = props.split(/,\s*(?:style|children|ref):/)[0];
        if (/\.backing\b/.test(expression)) renders.add('module');
        if (/\bbg-surface\b/.test(expression)) renders.add('bg-surface');
      }
    }
  }
  if (!css.length || !files) throw Error('No app stylesheets found');
  // CSS-only hits cannot establish that the app still renders an element.
  const stylesOnly = new Set();
  for (const sheet of css) {
    for (const ref of missing) {
      if (sheet.includes(ref) || sheet.includes(ref.replace(/([:#/@.\[\]])/g, '\\$1'))) {
        stylesOnly.add(ref);
        missing.delete(ref);
      }
    }
  }
  const owners = [...classes].filter(name => css.some(s => s.includes('.' + name + ':') || s.includes('.' + name + '{')));
  if (renders.has('module') && owners.length !== 1)
    throw Error('Cannot identify a unique shell backing class. Inspect its CSS module.');
  if (!renders.size)
    throw Error('Unknown shell backing markup. Inspect [' + backing + '] before trusting the fixture.');
  const names = [...renders].map(kind => kind === 'module' ? owners[0] : kind);
  const sheets = css.filter(s => names.some(name => s.includes('.' + name + ':') || s.includes('.' + name + '{')));
  if (!sheets.length) throw Error('No stylesheets for the app backing');
  // A stylesheet can be duplicated across entry points. Only its presence
  // matters when deciding whether to revisit this performance workaround.
  const broadRules = css.some(s => /:has\(\s*>\s*\.[\w-]+\s*\)\s*>\s*:/.test(s));
  const inlineClasses = pageModules.size === 1 ? [...pageModules][0].split(' ') : null;
  const inlineStyle = inlineClasses && css.filter(s => s.includes('.' + inlineClasses[2] + '[data-sticky]'))
    .sort((a,b) => a.length - b.length)[0];
  const inline = inlineStyle ? {classes:inlineClasses, style:inlineStyle} : null;
  const fade = dotFades.size === 1 ? [...dotFades][0] : null;
  const fadeStyle = fade && css.find(s => s.includes('.' + fade + '{'));
  const dot = fadeStyle ? {name:fade, style:fadeStyle} : null;
  const layout = composerModules.size === 1 ? [...composerModules.values()][0] : null;
  const layoutStyle = layout && css.find(s => s.includes('.' + layout.HomeDefaultSurface + '['));
  const composer = layoutStyle ? {layout, style:layoutStyle} : null;
  const signals = {files, stylesheets:css.length, checked:refs.length, paint:unique(renders), broadRules,
    inlineStyles:!!inline, dotStyles:!!dot, composerStyles:!!composer,
    present:refs.filter(v => !missing.has(v) && !stylesOnly.has(v)),
    cssOnly:unique(stylesOnly), absent:unique(missing)};
  return {signals, names, sheets, inline, dot, composer};
}

function review(signals, previous) {
  const notes = [];
  const present = new Set(signals.present);
  if (previous) {
    if (!Array.isArray(previous.present) || !Array.isArray(previous.paint))
      throw Error('Expected a previous --json report');
    for (const ref of previous.present) if (!present.has(ref) &&
        (signals.absent.includes(ref) || signals.cssOnly.includes(ref)))
      notes.push(ref + ' disappeared from the app scripts. Check for a rename or retire its mod code.' +
        (signals.cssOnly.includes(ref) ? ' A stylesheet still mentions it.' : ''));
    if (previous.paint.join() !== signals.paint.join())
      notes.push('Backing changed from ' + previous.paint.join() + ' to ' + signals.paint.join());
    for (const test of signals.paintTests || []) {
      const last = previous.paintTests?.find(t => t.theme === test.theme);
      if (last && JSON.stringify(last.stock) !== JSON.stringify(test.stock))
        notes.push('Stock ' + test.theme + ' backing or outline changed. Compare paintTests before removing any overrides.');
    }
  }
  const groups = [
    ['Transcript', ['thread-scroll-container', 'data-thread-user-message-navigation-content', 'data-mcp-app-scroll-host']],
    ['Glass shell', ['data-app-shell-frame', 'data-app-shell-page-surface', backing, 'data-app-shell-main-surface']],
    ['Sidebar motion', ['app-shell-left-panel', 'data-app-shell-sidebar-open', 'data-app-shell-page-sidebar',
      '--app-shell-animated-left-panel-width', '--app-shell-left-panel-width']],
    ['Composer', ['data-codex-composer-root', 'data-composer-body', 'data-thread-scroll-footer',
      'data-composer-layout', 'data-composer-placement', 'data-composer-trailing-controls']],
    ['Popup blur', ['data-menu-overlay-surface', 'data-radix-popper-content-wrapper', 'data-radix-menu-content']],
    ['Special menus', ['popover-content', 'data-menu-row-content', 'data-activity-inline-preview']],
    ['Modal glass', ['codex-dialog', 'data-modal-scroll', 'data-backdrop', 'unified-search-dialog']],
    ['Sidebar menus', ['data-sidebar-navigation-root', 'data-sidebar-chatgpt-conversation-key']],
    ['Model picker', ['data-model-picker-view', 'data-model-picker-power-slider']],
    ['Inline pages', [scroller, 'data-sticky', 'data-expand-search', 'data-app-shell-active-page',
      'data-mcp-app-frame', 'text-suggestion-description', 'thread-composer-gutters']],
    ['Code Review', ['data-plugin-contextual-sidebar', '@container/app-shell-detail-panel',
      '@container-size/pr-page', 'data-pull-request-changes', 'electron:bg-surface']],
    ['Dot', ['messaging-root', 'messages-scroll', 'data-orbit-profile-trigger', '--app-shell-content-fade']],
    ['Diagram sizing', ['data-code-block-preview-pane', 'data-mermaid-render-status']],
  ];
  for (const [feature, refs] of groups) {
    const lost = refs.filter(name => !present.has(name));
    if (lost.length) notes.push(feature + ' depends on ' + lost.join(', '));
  }
  if (!signals.broadRules)
    notes.push('No broad sibling rules like the print rule found. Check whether narrowRules can retire.');
  if (!signals.inlineStyles)
    notes.push('Inline header stylesheet changed. Check its layout and sticky paint. Only synthetic header styles were tested.');
  if (!signals.dotStyles)
    notes.push('Dot header styles changed. Check whether the separate gradient override can retire.');
  if (!signals.composerStyles)
    notes.push('Composer styles changed. Inspect the surface and body radius on Maps and new chat.');
  if (signals.absent.includes('data-app-shell-compact-page-gutter'))
    notes.push('Profile: check whether the sidebar inset workaround and its page marker can retire.');
  return notes;
}

// Synthetic Windows document, with the app's own backing CSS. Sample pixels
// rather than a single computed background, since layers can cover each other.
async function testPaint(browser, app, js, dark) {
  const page = await browser.newPage({ viewport:{width:600, height:360}, offline:true });
  try {
    await page.route('**/*', route => route.abort());
    const theme = dark ? 'dark' : 'light';
    const zoom = dark ? 1.25 : 1;
    await page.setContent('<!doctype html><html data-codex-os="win32" data-codex-window-type="electron" ' +
      'data-theme="' + theme + '" class="' + theme + '"><body>' +
      '<div id="root" data-app-shell-frame data-app-shell-page-surface="true">' +
      '<div data-app-shell-workspace><aside class="app-shell-left-panel"></aside>' +
      '<div data-app-shell-surface-backing></div><main data-app-shell-main-surface></main>' +
      '</div></div></body></html>');
    for (const content of app.sheets) await page.addStyleTag({content});
    await page.addStyleTag({content:
      ':root{color-scheme:' + theme + ';--color-surface:Canvas;--border-width-hairline:1px;--color-border:CanvasText}' +
      'body{margin:0;zoom:' + zoom + '}#root,[data-app-shell-workspace]{width:400px;height:200px;position:relative;isolation:isolate}' +
      '[data-app-shell-surface-backing],main{position:absolute;inset:0 0 0 100px}' +
      '.app-shell-left-panel{width:100px;height:200px}'});
    await page.locator('[' + backing + ']').evaluate((el, names) => el.classList.add(...names), app.names);

    async function sample() {
      const bytes = await page.screenshot({omitBackground:true});
      return page.evaluate(async ({src,zoom}) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image,0,0);
        const alpha = x => ctx.getImageData(x*zoom,100*zoom,1,1).data[3];
        const layer = document.querySelector('[data-app-shell-surface-backing]');
        const color = pseudo => getComputedStyle(layer,pseudo).backgroundColor;
        return {sidebar:alpha(50), chat:alpha(250), fill:color(null), before:color('::before'),
          after:color('::after'), outline:getComputedStyle(layer,'::after').outlineStyle};
      }, {src:'data:image/png;base64,' + bytes.toString('base64'), zoom});
    }

    const stock = await sample();
    if (stock.chat !== 255 || stock.sidebar !== 0)
      throw Error('Unexpected stock paint. Inspect the current app layout. ' + JSON.stringify(stock));
    const failures = [], checks = [];
    for (const [chrome, chat] of [[17,68],[75,25],[0,0]]) {
      await page.evaluate(({js,chrome,chat}) => {
        const opts = ['custom',chrome,chat,false,false,true,true,false,false,false,true,true];
        new Function('aeroSettings','windowSignature','location',js)(
          opts, opts.join('/'), {origin:'app://-',pathname:'/index.html'});
      }, {js,chrome,chat});
      const result = await sample();
      checks.push({chrome,chat,result});
      for (const [area, expected] of [['sidebar',chrome],['chat',chat]]) {
        if (Math.abs(result[area] - expected*2.55) > 2)
          failures.push(theme + ' ' + area + ' expected ' + expected + '% opacity, got ' +
            (result[area]/2.55).toFixed(1) + '% on [' + backing + '] with ::before ' +
            result.before + ' and ::after ' + result.after);
      }
      if (stock.outline !== result.outline) failures.push(theme + ' changed the shell outline');
    }
    await page.evaluate(() => document.dispatchEvent(new Event('windhawk-untinted-aero-release')));
    const released = await sample();
    if (JSON.stringify(stock) !== JSON.stringify(released)) failures.push(theme + ' failed to restore stock paint');
    return {theme,stock,checks,failures};
  } finally {
    await page.close();
  }
}

async function selfTest(browser) {
  // Change only the app's paint owner. A parent-only renderer must go from
  // working to fully opaque even though its selector still matches.
  const stub = `
    const [, edge, body] = aeroSettings;
    const layer = document.querySelector('[data-app-shell-surface-backing]');
    const sidebar = document.querySelector('.app-shell-left-panel');
    layer.style.backgroundColor = 'rgb(80 80 80 / ' + body + '%)';
    sidebar.style.backgroundColor = 'rgb(80 80 80 / ' + edge + '%)';
    document.addEventListener('windhawk-untinted-aero-release', () => {
      layer.style.backgroundColor = sidebar.style.backgroundColor = '';
    }, {once:true});
  `;
  // Reproduce a removed mode switch too, including its leftover CSS utility.
  const track = 'bg-background-mode-toggle-track';
  function fixture(module) {
    return scan([
      {name:'app.js',text:'"data-app-shell-surface-backing":true,className:' +
        (module ? 'join(m.backing,"absolute"),style:{};backing:"backing-example"' :
          '"absolute bg-surface"};button.className="' + track + '"')},
      {name:'app.css',text:'.' + track + '{color:red}' + (module ?
        '.backing-example:before{content:"";position:absolute;inset:0;z-index:-1;background:var(--color-surface)}' +
        '.backing-example:after{content:"";position:absolute;inset:0;outline:1px solid}' :
        '.bg-surface{background-color:var(--color-surface)}')},
    ], current + '\n.' + track);
  }
  const direct = fixture(false), moved = fixture(true);
  assert(moved.signals.cssOnly.includes(track));
  assert(review(moved.signals, direct.signals).some(note => note.includes(track)));
  assert(!review(direct.signals, direct.signals).some(note => note.includes(track)));
  const good = await testPaint(browser, direct, stub, false);
  const bad = await testPaint(browser, moved, stub, false);
  assert.deepEqual(good.failures, []);
  assert.equal(bad.checks[0].result.chat, 255);
  assert(bad.failures.some(s => s.includes('chat expected 68%')));
  for (const app of [direct,moved])
    assert.deepEqual((await testPaint(browser,app,current,true)).failures, []);
  assert.deepEqual(await activePages(browser,current,true), []);
  // Recreate the old lookup against a hidden backing in the same workspace.
  const stale = current.replace("visibleSurface(workspace, '[data-app-shell-surface-backing]')",
    "workspace.querySelector('[data-app-shell-surface-backing]')")
    .replace('[class~="w-[anchor-size(width)]"]', '.missing-anchor')
    .replace('[data-composer-body]:not([data-composer-layout])', '[data-composer-body]')
    .replace('form[data-composer-placement="panel"]', '[data-map-transition="composer"]')
    .replace('[data-composer-trailing-controls]', '.missing-controls')
    .replace('.from-surface.via-surface', '.missing-fade')
    .replace('set(mask, fade ?', 'set(mask, false ?');
  const issues = await activePages(browser,stale,false);
  for (const part of ['cached page hid','Dot still paints','Maps multiline composer expected radius',
    'Maps single composer expected radius','trailing controls','unnamed panel','pinned composer fade','embedded header edge'])
    assert(issues.some(s => s.includes(part)), 'missed ' + part);
  return {selfTest:'Detected changed backing paint, retired mode switch, cached pages, Dot fade, composer and dashboard regressions.'};
}

async function main() {
  const {values: opts} = parseArgs({options:{
    resources:{type:'string'}, source:{type:'string'}, baseline:{type:'string'},
    json:{type:'boolean'}, 'self-test':{type:'boolean'},
  }});
  const { chromium } = require('playwright');
  // The scrollbar clips the sticky element even when its thumb is clear.
  // Hiding scrollbars in headless mode bypasses that clip.
  const browser = await chromium.launch({channel:'msedge', headless:true,
    ignoreDefaultArgs:['--hide-scrollbars']});
  try {
    if (opts['self-test']) {
      const report = await selfTest(browser);
      console.log(opts.json ? JSON.stringify(report) : 'PASS ' + report.selfTest);
      return;
    }
    const folder = opts.resources || installedResources();
    const source = opts.source ? read(opts.source) : null;
    const js = source === null ? current : source.match(/R"JS\(([\s\S]+?)\)JS"/)?.[1];
    const modVersion = source === null ? currentVersion : source.match(/^\/\/ @version\s+(\S+)/m)?.[1];
    if (!js) throw Error('No kApplyStyle renderer in --source');
    const app = scan(assets(path.join(folder,'webview.asar')), js);
    const version = folder.match(/OpenAI\.Codex_([\d.]+)_/)?.[1] ?? 'unversioned';
    const previous = opts.baseline ? JSON.parse(read(opts.baseline)) : null;
    const paint = [], pageFailures = [];
    for (const dark of [false,true]) {
      paint.push(await testPaint(browser,app,js,dark));
      pageFailures.push(...await activePages(browser,js,dark,app));
    }
    const failures = [...paint.flatMap(test => test.failures), ...pageFailures];
    const report = {version,modVersion,...app.signals,paintTests:paint,pageFailures,failures};
    report.review = review(report, previous);
    if (opts.json) console.log(JSON.stringify(report,null,2));
    else {
      console.log('ChatGPT ' + version + ', mod ' + (modVersion || 'unversioned') + ', ' + report.checked + ' mod references, ' +
        report.stylesheets + ' stylesheets. Static matches do not prove live visibility.');
      console.log(report.absent.length + ' unmatched references including older fallbacks. Use --json for the full list.');
      if (report.cssOnly.length) console.log('Stylesheet only: ' + report.cssOnly.join(', '));
      for (const note of report.review) console.log('REVIEW ' + note);
      for (const fail of failures) console.log('FAIL ' + fail);
      if (!failures.length) console.log('PASS shell, cached headers, Dot fade, composers, embedded apps, scrolling and cleanup in light and scaled dark layouts');
    }
    if (failures.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}
main().catch(error => {
  if (process.argv.includes('--json')) console.log(JSON.stringify({incomplete:error.message}));
  else console.error('INCOMPLETE ' + error.message);
  process.exitCode = 2;
});
