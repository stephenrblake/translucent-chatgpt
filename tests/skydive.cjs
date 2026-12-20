// Compile the actual process selection and startup code with isolated hook stubs.
const assert = require('node:assert/strict');
const { source, section, runNative } = require('./mod-source.cjs');
assert.match(source, /^- EnableSkydive: false$/m);
assert.match(source, /^- SkydiveMinimizeBlur: true$/m);
assert.match(source, /^ {2}\$name: Enable Translucency in Skydive \(experimental\)$/m);
const minimizeSetting = section('- SkydiveMinimizeBlur:', '*/');
assert.match(minimizeSetting, /^ {2}\$name: Keep Skydive blurred when minimizing \(experimental\)$/m);
assert.match(minimizeSetting, /^ {2}#! \$showIf: \{EnableSkydive: true\}$/m);
assert.match(source, /^\/\/ @include +Skydive\.exe$/m);

runNative(String.raw`
#include <windows.h>
#include <stdexcept>
#include <string>
#include <string_view>
#include <cassert>
using namespace std::literals;
${section('enum class Host {', 'static Host CurrentHost()')}
Host requested;
void Wh_Log(const wchar_t*) {}
Host CurrentHost() { return requested; }
bool enabled, minimize, failChannel, failHook;
int channels, hooks, settings, closes;
bool OpenChannel() {
    ++channels;
    if (failChannel) throw std::runtime_error("channel setup failed");
    return true;
}
bool InitializeHook() { return !failHook; }
void CloseChannel() { ++closes; }
int Wh_GetIntSetting(std::wstring_view name) {
    ++settings;
    if (name == L"EnableSkydive") return enabled;
    assert(name == L"SkydiveMinimizeBlur");
    return minimize;
}
namespace skydive {
bool minimizeBlur;
#define Wh_SetFunctionHook(...) (++hooks, TRUE)
${section('BOOL Init() {', '}  // namespace skydive')}
#undef Wh_SetFunctionHook
}
${section('BOOL Wh_ModInit() {', 'void Wh_ModAfterInit()')}
${section('void Wh_ModUninit() {', '\n}')}
}
int main() {
    std::wstring app = LR"(C:\Program Files\WindowsApps\OpenAI.Codex_1.2.3.4_x64__2p2nqsd0c76g0\app\)";
    auto sky = app + LR"(resources\skydive\Skydive.exe)";
    auto chat = app + L"ChatGPT.exe";
    assert(IdentifyHost(sky, L"Skydive.exe --taskbar-action open") == Host::skydive);
    assert(IdentifyHost(chat, L"ChatGPT.exe") == Host::browser);
    assert(IdentifyHost(chat, L"ChatGPT.exe --type=renderer") == Host::other);
    assert(IdentifyHost(app + L"Skydive.exe", L"") == Host::other);
    assert(IdentifyHost(LR"(C:\Other\Skydive.exe)", L"") == Host::other);
    requested = Host::other;
    assert(!Wh_ModInit() && !settings && !channels && !hooks);
    requested = Host::skydive;
    assert(!Wh_ModInit() && settings == 1 && !channels && !hooks);
    enabled = true;
    for (bool value : {false, true}) {
        minimize = value;
        hooks = 0;
        assert(Wh_ModInit() && hooks == 3 && skydive::minimizeBlur == value);
        Wh_ModUninit();
        assert(!channels && !closes);
    }
    requested = Host::browser;
    hooks = settings = 0;
    assert(Wh_ModInit() && channels == 1 && !hooks && !settings);
    Wh_ModUninit();
    assert(closes == 1);
    failHook = true;
    assert(!Wh_ModInit() && channels == 2 && closes == 2);
    failChannel = true;
    assert(!Wh_ModInit() && channels == 3 && closes == 3);
}
`);
console.log('PASS packaged hosts, renderer exclusion, opt-in, minimize switch and channel isolation');
