// Windows desktop host. One STA and one WebView2 controller per --window process.
#define UNICODE
#include <windows.h>
#include <shellapi.h>
#include <wchar.h>
#include <ole2.h>
#ifdef __MINGW32__
// Clang supports the MIDL UUID attributes, but MinGW strips them by default.
#undef __uuidof
#undef MIDL_INTERFACE
#define MIDL_INTERFACE(x) struct __declspec(uuid(x))
#endif
#include "WebView2.h"

static HWND frame;
static ICoreWebView2Controller *controller;
static ICoreWebView2 *view;
static WCHAR url[128];
static size_t originLength;
static bool dirty, busy, projectDirty;
static const UINT ACTIVATE = WM_APP + 1, FINISH = WM_APP + 2;

// Callbacks are singletons with process lifetime. No heap or CRT ownership transfer.
template<class Interface, class A, class B, HRESULT (*invoke)(A,B)>
struct Callback final : Interface {
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID iid, void **out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (!IsEqualIID(iid, IID_IUnknown) && !IsEqualIID(iid, __uuidof(Interface)))
            return E_NOINTERFACE;
        *out = static_cast<Interface *>(this);
        AddRef();
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return 2; }
    ULONG STDMETHODCALLTYPE Release() override { return 1; }
    HRESULT STDMETHODCALLTYPE Invoke(A a, B b) override { return invoke(a, b); }
};

static HRESULT fail() {
    PostMessageW(frame, FINISH, 1, 0);
    return S_OK;
}

static bool local(LPCWSTR uri) {
    return uri && !wcsncmp(uri, url, originLength) &&
        (uri[originLength] == 0 || uri[originLength] == L'#');
}

static HRESULT navigation(ICoreWebView2 *, ICoreWebView2NavigationStartingEventArgs *args) {
    LPWSTR uri = nullptr;
    args->get_Uri(&uri);
    if (!local(uri)) args->put_Cancel(TRUE);
    CoTaskMemFree(uri);
    return S_OK;
}

static HRESULT external(ICoreWebView2 *, ICoreWebView2NewWindowRequestedEventArgs *args) {
    args->put_Handled(TRUE);
    BOOL user = FALSE;
    LPWSTR uri = nullptr;
    args->get_IsUserInitiated(&user);
    args->get_Uri(&uri);
    if (user && uri && (!wcsncmp(uri, L"https://github.com/", 19) ||
                        !wcsncmp(uri, L"https://huggingface.co/", 23)))
        ShellExecuteW(frame, L"open", uri, nullptr, nullptr, SW_SHOWNORMAL);
    CoTaskMemFree(uri);
    return S_OK;
}

static HRESULT statusMessage(ICoreWebView2 *, ICoreWebView2WebMessageReceivedEventArgs *args) {
    LPWSTR source = nullptr, msg = nullptr;
    args->get_Source(&source);
    if (local(source) && SUCCEEDED(args->TryGetWebMessageAsString(&msg)) && msg) {
        if (!wcscmp(msg, L"project-dirty")) projectDirty = true;
        if (!wcscmp(msg, L"project-clean")) projectDirty = false;
        if (!wcscmp(msg, L"dirty")) dirty = true;
        if (!wcscmp(msg, L"clean")) dirty = false;
        if (!wcscmp(msg, L"busy") || !wcscmp(msg, L"idle")) {
            busy = !wcscmp(msg, L"busy");
            SetWindowTextW(frame, busy ? L"ImageFusion Studio · 任务进行中" : L"ImageFusion Studio");
        }
    }
    CoTaskMemFree(source);
    CoTaskMemFree(msg);
    return S_OK;
}

static HRESULT processFailed(ICoreWebView2 *, ICoreWebView2ProcessFailedEventArgs *args) {
    COREWEBVIEW2_PROCESS_FAILED_KIND kind;
    if (SUCCEEDED(args->get_ProcessFailedKind(&kind)) &&
        (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED ||
         kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED))
        return fail();
    return S_OK;
}

static void resize() {
    if (!controller) return;
    RECT area;
    GetClientRect(frame, &area);
    controller->put_Bounds(area);
}

static HRESULT created(HRESULT hr, ICoreWebView2Controller *c) {
    if (FAILED(hr) || !c) return fail();
    controller = c;
    c->AddRef();
    if (FAILED(c->get_CoreWebView2(&view)) || !view) return fail();
    ICoreWebView2Settings *settings = nullptr;
    if (SUCCEEDED(view->get_Settings(&settings))) {
        settings->put_AreHostObjectsAllowed(FALSE);
        settings->put_IsStatusBarEnabled(FALSE);
        settings->put_AreDevToolsEnabled(FALSE);
        settings->put_IsWebMessageEnabled(TRUE);
        settings->put_IsZoomControlEnabled(FALSE);
        ICoreWebView2Settings3 *keys = nullptr;
        if (SUCCEEDED(settings->QueryInterface(__uuidof(ICoreWebView2Settings3), (void **)&keys))) {
            keys->put_AreBrowserAcceleratorKeysEnabled(FALSE);
            keys->Release();
        }
        settings->Release();
    }
    ICoreWebView2Controller4 *drag = nullptr;
    if (SUCCEEDED(c->QueryInterface(__uuidof(ICoreWebView2Controller4), (void **)&drag))) {
        drag->put_AllowExternalDrop(TRUE);
        drag->Release();
    }
#define EVENT(name, fn) static Callback<ICoreWebView2##name##EventHandler, ICoreWebView2 *, ICoreWebView2##name##EventArgs *, fn> fn##Handler
    EVENT(NavigationStarting, navigation);
    EVENT(NewWindowRequested, external);
    EVENT(WebMessageReceived, statusMessage);
    EVENT(ProcessFailed, processFailed);
#undef EVENT
    EventRegistrationToken token;
    if (FAILED(view->add_NavigationStarting(&navigationHandler, &token)) ||
        FAILED(view->add_NewWindowRequested(&externalHandler, &token)) ||
        FAILED(view->add_WebMessageReceived(&statusMessageHandler, &token)) ||
        FAILED(view->add_ProcessFailed(&processFailedHandler, &token))) return fail();
    resize();
    c->put_IsVisible(TRUE);
    if (FAILED(view->Navigate(url))) return fail();
    c->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    return S_OK;
}

static HRESULT environment(HRESULT hr, ICoreWebView2Environment *env) {
    static Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,
        HRESULT, ICoreWebView2Controller *, created> handler;
    if (FAILED(hr) || !env || FAILED(env->CreateCoreWebView2Controller(frame, &handler)))
        return fail();
    return S_OK;
}

static LRESULT CALLBACK procedure(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    switch (msg) {
    case WM_GETMINMAXINFO: {
        int dpi = GetDpiForWindow(hwnd);
        ((MINMAXINFO *)lp)->ptMinTrackSize = {MulDiv(840,dpi,96), MulDiv(580,dpi,96)};
        return 0;
    }
    case WM_DPICHANGED: {
        RECT *r = (RECT *)lp;
        SetWindowPos(hwnd, nullptr, r->left, r->top, r->right-r->left,
                     r->bottom-r->top, SWP_NOZORDER | SWP_NOACTIVATE);
        return 0;
    }
    case WM_MOVE:
        if (controller) controller->NotifyParentWindowPositionChanged();
        break;
    case WM_SIZE:
        if (controller) controller->put_IsVisible(wp != SIZE_MINIMIZED);
        if (wp != SIZE_MINIMIZED) resize();
        return 0;
    case WM_SETFOCUS:
        if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        return 0;
    case ACTIVATE:
        if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
        if (!SetForegroundWindow(hwnd)) FlashWindow(hwnd, TRUE);
        return 0;
    case WM_CLOSE:
        if (busy) { ShowWindow(hwnd, SW_MINIMIZE); return 0; }
        if ((dirty || projectDirty) && MessageBoxW(hwnd, L"还有尚未保存的修改。确定丢弃并关闭？",
            L"ImageFusion Studio", MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING) != IDYES) return 0;
        PostQuitMessage(0);
        return 0;
    case FINISH:
        PostQuitMessage((int)wp);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

// Session URL travels over an inherited pipe, never the command line.
// The only subsequent commands are focus and graceful shutdown.
static DWORD WINAPI commands(void *) {
    char cmd;
    DWORD n;
    while (ReadFile(GetStdHandle(STD_INPUT_HANDLE), &cmd, 1, &n, nullptr) && n && cmd == 'F')
        PostMessageW(frame, ACTIVATE, 0, 0);
    PostMessageW(frame, FINISH, 0, 0);
    return 0;
}

static bool readSession() {
    DWORD n;
    char ch;
    size_t i = 0;
    while (i < 127 && ReadFile(GetStdHandle(STD_INPUT_HANDLE), &ch, 1, &n, nullptr) && n) {
        if (ch == '\n') break;
        if (ch <= 32 || ch >= 127) return false;
        url[i++] = ch;
    }
    const WCHAR prefix[] = L"http://127.0.0.1:";
    if (wcsncmp(url, prefix, ARRAYSIZE(prefix)-1)) return false;
    WCHAR *p = url + ARRAYSIZE(prefix)-1;
    size_t digits = wcsspn(p, L"0123456789");
    if (!digits || digits > 5 || !wcstoul(p,nullptr,10) || wcstoul(p,nullptr,10)>65535) return false;
    p += digits;
    originLength = p - url + 1;
    return p[0] == '/' && p[1] == '#' && wcslen(p+2) == 48 &&
           wcsspn(p+2,L"0123456789abcdef") == 48;
}

extern "C" int studio_window(HINSTANCE instance, const WCHAR *root) {
    if (!readSession()) return 1;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if (FAILED(OleInitialize(nullptr))) return 1;
    static WCHAR path[32768];
    wcscpy(path, root);
    wcscat(path, L"\\WebView2Loader.dll");
    HMODULE loader = LoadLibraryExW(path, nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32 | LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR);
    if (!loader) return 1;
    auto create = (decltype(&CreateCoreWebView2EnvironmentWithOptions))
        GetProcAddress(loader, "CreateCoreWebView2EnvironmentWithOptions");
    if (!create) return 1;
    wcscpy(path, root);
    wcscat(path, L"\\data\\webview2");
    WNDCLASSW wc = {};
    wc.lpfnWndProc = procedure;
    wc.hInstance = instance;
    wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
    wc.lpszClassName = L"ImageFusionStudio11";
    if (!RegisterClassW(&wc)) return 1;
    RECT desk = {};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &desk, 0);
    const int w = desk.right - desk.left, h = desk.bottom - desk.top, dpi = GetDpiForSystem();
    int width = MulDiv(1440,dpi,96), height = MulDiv(940,dpi,96);
    if (width > w) width = w;
    if (height > h) height = h;
    frame = CreateWindowExW(0, wc.lpszClassName, L"ImageFusion Studio · 正在启动",
        WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, desk.left+(w-width)/2,
        desk.top+(h-height)/2, width, height, nullptr, nullptr, instance, nullptr);
    if (!frame) return 1;
    static Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,
        HRESULT, ICoreWebView2Environment *, environment> handler;
    if (FAILED(create(nullptr, path, nullptr, &handler))) return 1;
    HANDLE reader = CreateThread(nullptr, 0, commands, nullptr, 0, nullptr);
    if (!reader) return 1;
    CloseHandle(reader);
    ShowWindow(frame, width==w || height==h ? SW_SHOWMAXIMIZED : SW_SHOW);
    MSG msg = {};
    int result = 1;
    for (;;) {
        int next = GetMessageW(&msg, nullptr, 0, 0);
        if (next <= 0) { if (next == 0) result = (int)msg.wParam; break; }
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    if (controller) controller->Close();
    if (view) view->Release();
    if (controller) controller->Release();
    DestroyWindow(frame);
    OleUninitialize();
    return result;
}
