#define NAPI_VERSION 1
#include <node_api.h>
#include <windows.h>
#include <cstring>
#include <vector>
#include <memory>
#include <string>

namespace {
template<class T> T api(const char* name) {
    return reinterpret_cast<T>(GetProcAddress(GetModuleHandleW(nullptr), name));
}
struct FreeGlobal { void operator()(void* p) const { GlobalFree(p); } };
using Block = std::unique_ptr<void, FreeGlobal>;
Block allocate(const void* data, size_t bytes, size_t terminator) {
    Block block(GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, bytes + terminator));
    if (!block) return {};
    void* target = GlobalLock(block.get());
    if (!target) return {};
    std::memcpy(target, data, bytes);
    GlobalUnlock(block.get());
    return block;
}
bool publish(UINT format, Block& block) {
    if (!SetClipboardData(format, block.get())) return false;
    block.release();
    return true;
}
int write(const char16_t* text, size_t textLength, const char* html, size_t htmlLength, bool privacy) {
    const UINT htmlFormat = htmlLength ? RegisterClipboardFormatW(L"HTML Format") : 0;
    const UINT history = privacy ? RegisterClipboardFormatW(L"CanIncludeInClipboardHistory") : 0;
    const UINT cloud = privacy ? RegisterClipboardFormatW(L"CanUploadToCloudClipboard") : 0;
    if ((htmlLength && !htmlFormat) || (privacy && (!history || !cloud))) return 2;
    const DWORD zero = 0;
    auto plain = allocate(text, textLength * sizeof(char16_t), sizeof(char16_t));
    auto rich = htmlLength ? allocate(html, htmlLength, 1) : Block{};
    auto noHistory = privacy ? allocate(&zero, sizeof zero, 0) : Block{};
    auto noCloud = privacy ? allocate(&zero, sizeof zero, 0) : Block{};
    if (!plain || (htmlLength && !rich) || (privacy && (!noHistory || !noCloud))) return 2;
    // An owned window is required. Opening with nullptr leaves no owner after EmptyClipboard.
    const HWND owner = CreateWindowExW(0, L"STATIC", L"", 0, 0, 0, 0, 0,
                                       HWND_MESSAGE, nullptr, GetModuleHandleW(nullptr), nullptr);
    if (!owner) return 2;
    if (!OpenClipboard(owner)) {
        DestroyWindow(owner);
        return 1;
    }
    const bool emptied = EmptyClipboard();
    const bool success = emptied &&
        (!privacy || (publish(history, noHistory) && publish(cloud, noCloud))) &&
        (!htmlLength || publish(htmlFormat, rich)) && publish(CF_UNICODETEXT, plain);
    if (emptied && !success) EmptyClipboard();
    const bool closed = CloseClipboard();
    DestroyWindow(owner);
    return success && closed ? 0 : 2;
}
napi_value copy(napi_env env, napi_callback_info info) {
    const auto args = api<decltype(&napi_get_cb_info)>("napi_get_cb_info");
    const auto utf16 = api<decltype(&napi_get_value_string_utf16)>("napi_get_value_string_utf16");
    const auto utf8 = api<decltype(&napi_get_value_string_utf8)>("napi_get_value_string_utf8");
    const auto boolean = api<decltype(&napi_get_value_bool)>("napi_get_value_bool");
    const auto number = api<decltype(&napi_create_int32)>("napi_create_int32");
    napi_value argv[3], result = nullptr;
    size_t count = 3, textLength = 0, htmlLength = 0;
    bool privacy = false;
    int status = 2;
    if (args && utf16 && utf8 && boolean && number &&
        args(env, info, &count, argv, nullptr, nullptr) == napi_ok && count == 3 &&
        utf16(env, argv[0], nullptr, 0, &textLength) == napi_ok && textLength <= 2097152 &&
        utf8(env, argv[1], nullptr, 0, &htmlLength) == napi_ok && htmlLength <= 4194304 &&
        boolean(env, argv[2], &privacy) == napi_ok) {
        try {
            std::vector<char16_t> text(textLength + 1);
            std::vector<char> html(htmlLength + 1);
            if (utf16(env, argv[0], text.data(), text.size(), nullptr) == napi_ok &&
                utf8(env, argv[1], html.data(), html.size(), nullptr) == napi_ok &&
                std::char_traits<char16_t>::length(text.data()) == textLength &&
                std::strlen(html.data()) == htmlLength) {
                status = write(text.data(), textLength, html.data(), htmlLength, privacy);
            }
        } catch (...) { status = 2; }
    }
    if (number) number(env, status, &result);
    return result;
}
}
NAPI_MODULE_INIT() {
    const auto create = api<decltype(&napi_create_function)>("napi_create_function");
    napi_value function = nullptr;
    if (create && create(env, "copy", 4, copy, nullptr, &function) == napi_ok) return function;
    return exports;
}
