// Exercise a real local pipe and the bootstrap retry limits without loading Electron.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { section, runNative } = require('./mod-source.cjs');

// Node may be available before Electron exposes the browser APIs. These
// callbacks must only spend probes, not the three full install attempts.
const probe = new vm.Script(section('R"CHECK(', ')CHECK"').slice('R"CHECK('.length));
function ready(electron, type = 'browser') {
  const process = {
    type,
    execPath: 'mock',
    getBuiltinModule: () => ({ createRequire: () => () => {
      if (!electron) throw Error('Electron is not registered yet');
      return electron;
    } }),
  };
  return probe.runInNewContext({ process });
}
const available = { app: {}, webContents: {} };
assert.equal(ready(available, 'renderer'), false);
assert.equal(ready(null), false);
assert.equal(ready({ app: {} }), false);
assert.equal(ready({ webContents: {} }), false);
assert.equal(ready(available), true);

runNative(String.raw`
#include <windows.h>
#include <aclapi.h>
#include <atomic>
#include <cassert>
#include <string>
#include <string_view>
${section('HANDLE CreateSettingsPipe(', 'bool OpenChannel()')}

void CheckPipe() {
    auto path = R"(\\.\pipe\translucent-chatgpt-test-)" + std::to_string(GetCurrentProcessId());
    HANDLE pipe = CreateSettingsPipe(path.c_str());
    assert(pipe != INVALID_HANDLE_VALUE);
    PACL acl;
    PSECURITY_DESCRIPTOR descriptor;
    assert(GetSecurityInfo(pipe, SE_KERNEL_OBJECT, DACL_SECURITY_INFORMATION,
                           nullptr, nullptr, &acl, nullptr, &descriptor) == ERROR_SUCCESS);
    assert(acl && acl->AceCount == 1);
    void* entry;
    assert(GetAce(acl, 0, &entry));
    auto ace = static_cast<ACCESS_ALLOWED_ACE*>(entry);
    assert(ace->Header.AceType == ACCESS_ALLOWED_ACE_TYPE);
    HANDLE token;
    SE_TOKEN_USER user{};
    DWORD size;
    assert(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token));
    assert(GetTokenInformation(token, TokenUser, &user, sizeof(user), &size));
    assert(EqualSid(&ace->SidStart, user.TokenUser.User.Sid));
    CloseHandle(token);
    LocalFree(descriptor);
    HANDLE client = CreateFileA(path.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr,
                                OPEN_EXISTING, FILE_FLAG_OVERLAPPED, nullptr);
    assert(client != INVALID_HANDLE_VALUE);
    ULONG pid;
    assert(GetNamedPipeClientProcessId(pipe, &pid) && pid == GetCurrentProcessId());
    CloseHandle(client);
    CloseHandle(pipe);
}

using Handle = void*;
std::atomic_flag g_bootstrapping{};
std::atomic<bool> g_stopping{};
HANDLE g_stop;
std::string g_bootstrap = "install";
int probes, installs, logs;
std::string_view scenario;
void Wh_Log(const wchar_t*) { ++logs; }
void* g_getIsolate() { return &probes; }
Handle* g_call(void*, Handle* result, void*, Handle, Handle, int, Handle*) { return result; }
bool RunInContext(void*, Handle, std::string_view code) {
    if (code == g_bootstrap) {
        ++installs;
        return scenario == "success";
    }
    ++probes;
    return scenario != "no-browser" && probes > 4;
}
${section('Handle* Bootstrap(', 'bool InstallBrowserHook(')}
int main(int argc, char** argv) {
    assert(argc == 2);
    scenario = argv[1];
    CheckPipe();
    g_stop = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    Handle value = &probes;
    for (int i = 0; i < 1000; ++i)
        assert(Bootstrap(nullptr, &value, &probes, value, nullptr, 0, nullptr) == &value);
    if (scenario == "success") {
        assert(probes == 5 && installs == 1 && !logs);
        assert(WaitForSingleObject(g_stop, 0) == WAIT_TIMEOUT);
    } else {
        if (scenario == "no-browser") assert(probes == 256 && !installs);
        else assert(probes == 7 && installs == 3);
        assert(logs == 1 && WaitForSingleObject(g_stop, 0) == WAIT_OBJECT_0);
    }
    CloseHandle(g_stop);
}
`, [['success'], ['no-browser'], ['failed-install']]);
console.log('PASS settings pipe permissions, local connection and bounded bootstrap retries');
