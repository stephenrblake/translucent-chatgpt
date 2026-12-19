// Exercise the embedded main-process listener without Windhawk or Electron.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'translucent-chatgpt.wh.cpp'), 'utf8');
const live = source.split('R"LIVE(')[1].split(')LIVE"')[0];
const connect = vm.runInNewContext('(' + live + ')');
const flush = () => new Promise(resolve => setImmediate(resolve));
const line = mode => '1.1/' + mode + '/60/60' + '/false'.repeat(9) + '\n';

function contents(type = 'window', url = 'app://-/index.html?test') {
  const c = new EventEmitter();
  c.getType = () => type;
  c.getURL = () => url;
  c.isDestroyed = () => false;
  c.calls = [];
  c.context = vm.createContext({
    window: {}, location: { origin: 'app://-', pathname: new URL(url).pathname }, Event,
    document: {
      documentElement: { getAttribute: () => c.signature },
      dispatchEvent() { c.signature = undefined; },
    },
    applied(signature) { c.signature = signature; },
  });
  c.context.window.top = c.context.window;
  c.executeJavaScript = async code => {
    c.calls.push(code);
    if (c.block) await c.block;
    return vm.runInContext(code, c.context);
  };
  return c;
}

async function run() {
  const app = new EventEmitter();
  app.whenReady = () => Promise.resolve();
  const slow = contents(), active = contents(), embedded = contents('webview');
  const other = contents('window', 'app://-/other.html');
  const webContents = { getAllWebContents: () => [slow, active, embedded, other] };
  const socket = new EventEmitter();
  socket.unref = () => {};
  socket.destroy = () => { socket.closed = true; };
  function install(settings, signature) {
    if (settings.length !== 12 || settings.slice(3).some(v => typeof v !== 'boolean'))
      throw Error('bad settings');
    applied(signature);
  }
  connect({ app, webContents }, socket, 'session', install);
  let resume;
  slow.block = new Promise(resolve => { resume = resolve; });
  const send = data => socket.emit('data', Buffer.from(data));
  send(line('low').slice(0, 6));
  await flush();
  assert.equal(active.calls.length, 0);
  send(line('low').slice(6));
  await flush();
  assert.equal(active.signature, line('low').trim());
  send(line('low'));
  assert.equal(active.calls.length, 1);
  send(line('full') + line('balanced'));
  await flush();
  assert.equal(active.signature, line('balanced').trim());
  assert.equal(active.calls.length, 2);
  assert(!active.calls[1].includes('function install'), 'resent cached installer');
  for (let i = 0; i < 50; i++) send(line(i % 2 ? 'full' : 'low'));
  await flush();
  assert.equal(active.signature, line('full').trim());
  assert.equal(slow.calls.length, 1);
  resume();
  await flush();
  assert.equal(slow.calls.length, 2);
  assert.equal(slow.signature, active.signature);
  assert.equal(embedded.calls.length + other.calls.length, 0);

  // A renderer can lose its script context while navigating. Its siblings
  // should update immediately and the next load should replay the latest save.
  const execute = slow.executeJavaScript;
  slow.executeJavaScript = async () => { throw Error('Context destroyed'); };
  send(line('balanced'));
  await flush();
  assert.equal(active.signature, line('balanced').trim());
  assert.equal(slow.signature, line('full').trim());
  slow.executeJavaScript = execute;
  slow.emit('did-finish-load');
  await flush();
  assert.equal(slow.signature, active.signature);

  const fresh = contents('window', 'about:blank');
  app.emit('web-contents-created', {}, fresh);
  fresh.getURL = () => 'app://-/index.html';
  fresh.context.location.pathname = '/index.html';
  fresh.emit('did-finish-load');
  await flush();
  assert.equal(fresh.signature, active.signature);
  fresh.emit('destroyed');
  socket.emit('close');
  await flush();
  assert(socket.closed);
  assert.equal(app.listenerCount('web-contents-created'), 0);
  for (const c of [slow, active, other]) {
    assert.equal(c.listenerCount('did-finish-load'), 0);
    assert.equal(c.listenerCount('destroyed'), 0);
    assert.equal(c.signature, undefined);
  }
  assert.equal(fresh.calls.length, 1, 'dispatched into destroyed window');
  console.log('PASS split and batched saves, stalled sibling, navigation recovery, rapid saves, fresh window and unload');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
