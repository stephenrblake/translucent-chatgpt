// Compile the mod's native settings reader against an in-memory Windhawk store.
// No mod installation or changes to the user's settings are needed.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'translucent-chatgpt.wh.cpp'), 'utf8');
const preset = source.match(/^- Transparency: (\w+)$/m)[1];
assert.equal(preset, 'balanced');
assert.match(source, /^- TranslucentNotificationPopups: true$/m);
const reader = source.slice(source.indexOf('int ReadOpacity('), source.indexOf('bool RunInContext('));
assert(reader.includes('std::string ReadSettings()'));
const defaults = ['ChromeOpacity', 'ChatOpacity', 'ChromeTransparency', 'ChatTransparency']
  .map(key => {
    const value = source.match(new RegExp('^- ' + key + ': (-?\\d+)$', 'm'))?.[1];
    assert(value, 'Missing default for ' + key);
    return '{L"' + key + '", ' + value + '}';
  });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'translucent-settings-'));
try {
  fs.writeFileSync(path.join(dir, 'test.cpp'), `
#include <algorithm>
#include <cassert>
#include <map>
#include <string>
#include <string_view>
using PCWSTR = const wchar_t*;
std::map<std::wstring, int> values = { ${defaults.join(', ')} };
PCWSTR mode = L"${preset}";
int Wh_GetIntSetting(PCWSTR key) { return values[key]; }
namespace WindhawkUtils {
struct StringSetting {
    static StringSetting make(PCWSTR) { return {}; }
    PCWSTR get() const { return mode; }
};
}
std::string VersionPrefix() { return "test/"; }
${reader}
void check(int chrome, int chat) {
    assert(ReadSettings().starts_with("test/custom/" + std::to_string(chrome) +
                                     "/" + std::to_string(chat) + "/"));
}
int main() {
    assert(ReadSettings().starts_with("test/balanced/"));
    values[L"TranslucentNotificationPopups"] = 1;
    assert(ReadSettings().ends_with("/true\\n"));
    values[L"TranslucentNotificationPopups"] = 0;
    assert(ReadSettings().ends_with("/false\\n"));
    mode = L"custom";
    check(10, 50);
    for (int i = 0; i <= 100; ++i) {
        values[L"ChromeTransparency"] = i;
        values[L"ChatTransparency"] = 100 - i;
        check(100 - i, i);
    }
    values[L"ChromeOpacity"] = 0;
    values[L"ChatTransparency"] = 27;
    values[L"ChromeTransparency"] = 81;
    check(0, 73);
    values[L"ChatOpacity"] = 100;
    values[L"ChromeOpacity"] = -1;
    check(19, 100);
    values[L"ChromeOpacity"] = 36;
    values[L"ChatOpacity"] = 42;
    check(36, 42);
}
`);
  const compiler = process.env.CXX || path.join(process.env.ProgramFiles, 'Windhawk', 'Compiler', 'bin', 'clang++.exe');
  execFileSync(compiler, ['--config=x86_64-w64-windows-gnu.cfg', '-std=c++23', '-static',
    'test.cpp', '-o', 'test.exe'], { cwd: dir, stdio: 'inherit' });
  execFileSync(path.join(dir, 'test.exe'), [], { stdio: 'inherit' });
  console.log('PASS fresh install, 1.0 tint inheritance and independent 1.1 overrides');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
