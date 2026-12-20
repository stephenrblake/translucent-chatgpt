// Compile the mod's native settings reader against an in-memory Windhawk store.
// No mod installation or changes to the user's settings are needed.
const assert = require('node:assert/strict');

const { source, section, runNative } = require('./mod-source.cjs');
const preset = source.match(/^- Transparency: (\w+)$/m)[1];
assert.equal(preset, 'balanced');
assert.match(source, /^- TranslucentNotificationPopups: true$/m);
for (const pane of ['Chrome', 'Chat']) {
  const saved = section('- ' + pane + 'Transparency:', '\n- ');
  assert(saved.includes('$showIf: {Transparency: custom, ' + pane + 'Opacity: -1}'));
}
const reader = section('int ReadOpacity(', 'bool RunInContext(');
assert(reader.includes('std::string ReadSettings()'));
const defaults = ['ChromeOpacity', 'ChatOpacity', 'ChromeTransparency', 'ChatTransparency']
  .map(key => {
    const value = source.match(new RegExp('^- ' + key + ': (-?\\d+)$', 'm'))?.[1];
    assert(value, 'Missing default for ' + key);
    return '{L"' + key + '", ' + value + '}';
  });
runNative(`
#include <algorithm>
#include <cassert>
#include <map>
#include <string>
#include <string_view>
using PCWSTR = const wchar_t*;
std::map<std::wstring, int> values = { ${defaults.join(', ')} };
PCWSTR mode = L"${preset}";
int Wh_GetIntSetting(PCWSTR key) {
    const std::wstring_view name(key);
    if (name.starts_with(L"Chrome") || name.starts_with(L"Chat"))
        assert(std::wstring_view(mode) == L"custom");
    if (name == L"ChromeTransparency") assert(values[L"ChromeOpacity"] == -1);
    if (name == L"ChatTransparency") assert(values[L"ChatOpacity"] == -1);
    return values[key];
}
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
    mode = L"low";
    assert(ReadSettings().starts_with("test/low/"));
    mode = L"custom";
    check(36, 42);
    values[L"ChromeOpacity"] = values[L"ChatOpacity"] = -1;
    check(19, 73);
}
`);
console.log('PASS fresh install, 1.0 tint inheritance and independent 1.1 overrides');
