// Exercise the code distributed by Windhawk directly, without a second copy.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'translucent-chatgpt.wh.cpp'), 'utf8');
const version = source.match(/^\/\/ @version\s+(\S+)/m)?.[1];
assert(version, 'Missing Windhawk version');

function section(start, end) {
  const i = source.indexOf(start);
  const j = source.indexOf(end, i + start.length);
  assert(i >= 0 && j > i, 'Missing source section from ' + start + ' to ' + end);
  return source.slice(i, j);
}

function embedded(tag) {
  const start = 'R"' + tag + '(';
  return section(start, ')' + tag + '"').slice(start.length);
}

function runNative(code, cases = [[]]) {
  const compiler = process.env.CXX ||
    path.join(process.env.ProgramFiles, 'Windhawk', 'Compiler', 'bin', 'clang++.exe');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'translucent-test-'));
  try {
    fs.writeFileSync(path.join(dir, 'test.cpp'), code);
    execFileSync(compiler, ['--config=x86_64-w64-windows-gnu.cfg', '-std=c++23', '-static',
      'test.cpp', '-o', 'test.exe'], { cwd: dir, stdio: 'inherit' });
    for (const args of cases)
      execFileSync(path.join(dir, 'test.exe'), args, { stdio: 'inherit' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { source, version, section, runNative, js: embedded('JS'), live: embedded('LIVE') };
