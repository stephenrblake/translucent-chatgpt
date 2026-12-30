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
const { js: current } = require('./mod-source.cjs');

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
  let files = 0;
  for (const {name, text} of entries) {
    files++;
    if (name.endsWith('.css')) {
      css.push(text);
      continue;
    }
    for (const ref of missing) if (text.includes(ref)) missing.delete(ref);
    // Resolve the CSS module export, never the generated suffix.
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
  const signals = {files, stylesheets:css.length, checked:refs.length, paint:unique(renders), broadRules,
    present:refs.filter(v => !missing.has(v) && !stylesOnly.has(v)),
    cssOnly:unique(stylesOnly), absent:unique(missing)};
  return {signals, names, sheets};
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
    ['Composer', ['data-codex-composer-root', 'data-composer-body', 'data-thread-scroll-footer']],
    ['Popup blur', ['data-menu-overlay-surface', 'data-radix-popper-content-wrapper', 'data-radix-menu-content']],
    ['Sidebar menus', ['data-sidebar-navigation-root', 'data-sidebar-chatgpt-conversation-key']],
    ['Model picker', ['data-model-picker-view', 'data-model-picker-power-slider']],
    ['Catalog', [scroller, 'data-sticky', 'data-expand-search']],
    ['Dot', ['messaging-root', 'messages-scroll', 'data-orbit-profile-trigger']],
    ['Diagram sizing', ['data-code-block-preview-pane', 'data-mermaid-render-status']],
  ];
  for (const [feature, refs] of groups) {
    const lost = refs.filter(name => !present.has(name));
    if (lost.length) notes.push(feature + ' depends on ' + lost.join(', '));
  }
  if (!signals.broadRules)
    notes.push('No broad sibling rules like the print rule found. Check whether narrowRules can retire.');
  if (signals.absent.includes('data-app-shell-compact-page-gutter'))
    notes.push('Profile: check whether the sidebar inset workaround and its page marker can retire.');
  if (signals.absent.includes('@container/skills-grid') && !present.has('@container/page-grid'))
    notes.push('Catalog: check the grid enclosing the sticky header. The old container name is absent.');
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
  return {selfTest:'Detected the move to ::before and the retired mode switch. The current mod handles both paint owners.'};
}

async function main() {
  const {values: opts} = parseArgs({options:{
    resources:{type:'string'}, source:{type:'string'}, baseline:{type:'string'},
    json:{type:'boolean'}, 'self-test':{type:'boolean'},
  }});
  const { chromium } = require('playwright');
  const browser = await chromium.launch({channel:'msedge', headless:true});
  try {
    if (opts['self-test']) {
      const report = await selfTest(browser);
      console.log(opts.json ? JSON.stringify(report) : 'PASS ' + report.selfTest);
      return;
    }
    const folder = opts.resources || installedResources();
    const js = opts.source ? read(opts.source).match(/R"JS\(([\s\S]+?)\)JS"/)?.[1] : current;
    if (!js) throw Error('No kApplyStyle renderer in --source');
    const app = scan(assets(path.join(folder,'webview.asar')), js);
    const version = folder.match(/OpenAI\.Codex_([\d.]+)_/)?.[1] ?? 'unversioned';
    const previous = opts.baseline ? JSON.parse(read(opts.baseline)) : null;
    const paint = [];
    for (const dark of [false,true]) paint.push(await testPaint(browser,app,js,dark));
    const failures = paint.flatMap(test => test.failures);
    const report = {version,...app.signals,paintTests:paint,failures};
    report.review = review(report, previous);
    if (opts.json) console.log(JSON.stringify(report,null,2));
    else {
      console.log('ChatGPT ' + version + ', ' + report.checked + ' mod references, ' +
        report.stylesheets + ' stylesheets. Static matches do not prove live visibility.');
      console.log(report.absent.length + ' unmatched references including older fallbacks. Use --json for the full list.');
      if (report.cssOnly.length) console.log('Stylesheet only: ' + report.cssOnly.join(', '));
      for (const note of report.review) console.log('REVIEW ' + note);
      for (const fail of failures) console.log('FAIL ' + fail);
      if (!failures.length) console.log('PASS shell pixels, outline and cleanup in light and scaled dark layouts');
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
