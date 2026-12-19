// Run with Node.js, Playwright and Microsoft Edge. This exercises the embedded
// installer in isolated pages. Native delivery requires a separate desktop test.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const file = path.join(__dirname, '..', 'translucent-chatgpt.wh.cpp');
const source = fs.readFileSync(file, 'utf8');
const js = source.split('R"JS(')[1].split(')JS"')[0];
const version = source.match(/^\/\/ @version\s+(\S+)/m)[1];

function exerciseDocument({ js, version, reverse }) {
  const root = document.documentElement;
  const key = 'data-aero-window-settings';
  const apply = new Function('aeroSettings', 'windowSignature', 'location', js);
  const location = { origin: 'app://-', pathname: '/index.html' };
  const timers = new Set();
  const start = window.setInterval;
  const stop = window.clearInterval;
  window.setInterval = (fn, ms, ...args) => {
    const id = start(fn, ms, ...args);
    timers.add(id);
    return id;
  };
  window.clearInterval = id => {
    timers.delete(id);
    stop(id);
  };

  const presets = [
    ['low', '30%', '92%'],
    ['balanced', '10%', '50%'],
    ['full', '0%', '0%'],
    ['custom', '31%', '78%'],
    ['custom', '100%', '0%', 100, 0],
    ['custom', '0%', '100%', 0, 100],
  ];
  for (let k = 0; k < 512; k++) {
    const mask = reverse ? 511 - k : k;
    const [preset, chrome, chat, edge = 31, body = 78] = presets[k % presets.length];
    const flags = Array.from({ length: 9 }, (_, i) => Boolean(mask & (1 << i)));
    const settings = [preset, edge, body, ...flags];
    const signature = version + '/' + settings.join('/');
    apply(settings, signature, location);
    apply(settings, signature, location);
    if (
      root.getAttribute(key) !== signature ||
      timers.size !== 0 ||
      document.querySelectorAll('style[data-codex-aero-section="base"]').length !== 1 ||
      root.style.getPropertyValue('--aero-chrome-tint') !== chrome ||
      root.style.getPropertyValue('--aero-chat-tint') !== chat
    ) {
      throw Error('Unexpected installation for ' + signature);
    }
  }
  document.dispatchEvent(new Event('windhawk-untinted-aero-release'));
  if (
    root.hasAttribute(key) || timers.size || document.adoptedStyleSheets.length ||
    document.querySelector('style[data-codex-aero-section]')
  ) {
    throw Error('Release left a timer, marker or stylesheet behind');
  }
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    await Promise.all([false, true].map(async reverse => {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.setContent(
        '<html data-codex-os="win32" data-codex-window-type="electron">' +
        '<head></head><body><div id="root"></div></body></html>',
      );
      await page.evaluate(exerciseDocument, { js, version, reverse });
      if (errors.length) throw Error(errors[0]);
    }));
    console.log('PASS two documents, 512 switch combinations each, duplicate saves and release');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
