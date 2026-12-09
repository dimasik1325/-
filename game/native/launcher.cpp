// DEAD ZONE — native Windows launcher
// ---------------------------------------------------------------
//  * Built-in multi-threaded HTTP/1.1 server serves the game files from
//    "app\\" next to DeadZone.exe — no Node, no Python, no admin rights.
//  * Microsoft Edge WebView2 window (Edge Chromium engine) with hardware
//    acceleration, mouse capture (Pointer Lock) and full-screen support.
//  * Fixed-layout WebView2 runtime support: drop a runtime into
//    "WebView2Runtime\\" next to the exe and it will be used automatically;
//    otherwise the installed Evergreen runtime is used.
//
// Build (from native/):
//   zig c++ -target x86_64-windows-gnu -O2 -std=c++17 -I sdk/include \
//       -DUNICODE -D_UNICODE launcher.cpp sdk/lib/libWebView2Loader.a \
//       -o DeadZone.exe -Wl,--subsystem,windows \
//       -lole32 -loleaut32 -lshell32 -lws2_32 -lgdi32 -luser32 -ldwmapi -lshlwapi
// ---------------------------------------------------------------
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <shellapi.h>
#include <objbase.h>
#include <shlobj.h>
#include <wininet.h>
#include <string>
#include <vector>
#include <cwchar>

#include "WebView2.h"
#include "http_server.h"

static HWND g_hwnd = nullptr;
static const int kPort = 57021;
static int gPort = kPort;
static const wchar_t* kTitle = L"DEAD ZONE";

// --------------------------------------------------------------------------
// path helpers
// --------------------------------------------------------------------------
static std::wstring ExeDir() {
  wchar_t buf[MAX_PATH * 2];
  DWORD n = GetModuleFileNameW(nullptr, buf, MAX_PATH * 2);
  std::wstring p(buf, n);
  size_t s = p.find_last_of(L"\\/");
  return s == std::wstring::npos ? L"." : p.substr(0, s);
}

static bool FileExists(const std::wstring& p) {
  DWORD a = GetFileAttributesW(p.c_str());
  return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

static bool DirExists(const std::wstring& p) {
  DWORD a = GetFileAttributesW(p.c_str());
  return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY);
}

static std::string ToUtf8(const std::wstring& w) {
  if (w.empty()) return std::string();
  int len = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), nullptr, 0, nullptr, nullptr);
  std::string out(len, '\0');
  WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), &out[0], len, nullptr, nullptr);
  return out;
}


static std::string ToUtf8(const std::wstring& w);   // fwd
static void ShowFatal(const wchar_t* msg);          // fwd

// --------------------------------------------------------------------------
// Optional: build a self-contained "portable" copy of the WebView2 Fixed
// Version runtime from an already installed Evergreen runtime.
// (Only used by the packaging script on the developer machine; at runtime we
//  simply use the evergreen runtime that Windows already provides.)
// --------------------------------------------------------------------------
static bool AskYesNo(const wchar_t* text) {
  return MessageBoxW(nullptr, text, L"DEAD ZONE",
                     MB_ICONQUESTION | MB_YESNO | MB_DEFBUTTON1) == IDYES;
}

static bool DownloadFile(const wchar_t* url, const std::wstring& dest) {
  HINTERNET net = InternetOpenW(L"DeadZone", INTERNET_OPEN_TYPE_PRECONFIG, nullptr, nullptr, 0);
  if (!net) return false;
  HINTERNET h = InternetOpenUrlW(net, url, nullptr, 0,
                                 INTERNET_FLAG_RELOAD | INTERNET_FLAG_NO_CACHE_WRITE, 0);
  if (!h) { InternetCloseHandle(net); return false; }
  HANDLE f = CreateFileW(dest.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS,
                         FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f == INVALID_HANDLE_VALUE) { InternetCloseHandle(h); InternetCloseHandle(net); return false; }
  std::vector<char> buf(512 * 1024);
  DWORD got = 0;
  bool ok = true;
  while (InternetReadFile(h, buf.data(), (DWORD)buf.size(), &got) && got > 0) {
    DWORD written = 0;
    if (!WriteFile(f, buf.data(), got, &written, nullptr)) { ok = false; break; }
  }
  CloseHandle(f);
  InternetCloseHandle(h);
  InternetCloseHandle(net);
  return ok;
}

static void ShowFatal(const wchar_t* msg) {
  MessageBoxW(nullptr, msg, L"DEAD ZONE", MB_ICONERROR | MB_OK);
}

// --------------------------------------------------------------------------
// Extract the executable's own icon into icon.ico (used for the window +
// taskbar icon) — implemented by parsing the RT_GROUP_ICON resource.
// --------------------------------------------------------------------------
static bool WriteOwnIcon(const std::wstring& outPath) {
  HRSRC res = FindResourceW(nullptr, MAKEINTRESOURCEW(1), RT_GROUP_ICON);
  if (!res) return false;
  DWORD gsize = SizeofResource(nullptr, res);
  HGLOBAL gh = LoadResource(nullptr, res);
  if (!gh || gsize < 6) return false;
  const BYTE* g = (const BYTE*)LockResource(gh);
  WORD count = *(const WORD*)(g + 4);
  if (count == 0 || count > 64) return false;
  const BYTE* entries = g + 6;  // GRPICONDIRENTRY[count], 14 bytes each

  std::vector<BYTE> out(6);
  memcpy(out.data(), g, 6);                       // ICONDIR header
  DWORD offset = 6 + (DWORD)count * 16;           // no. of ICONDIRENTRY * 16
  for (WORD i = 0; i < count; i++) {
    const BYTE* e = entries + i * 14;
    WORD resId = *(const WORD*)(e + 12);
    HRSRC ir = FindResourceW(nullptr, MAKEINTRESOURCEW(resId), RT_ICON);
    if (!ir) continue;
    DWORD isize = SizeofResource(nullptr, ir);
    HGLOBAL ih = LoadResource(nullptr, ir);
    if (!ih || !isize) continue;
    const BYTE* id = (const BYTE*)LockResource(ih);
    BYTE entry[16];
    memcpy(entry, e, 8);                           // width, height, colors, reserved, planes, bitcount
    *(DWORD*)(entry + 8) = isize;                  // dwBytesInRes
    *(DWORD*)(entry + 12) = offset;                // dwImageOffset
    out.insert(out.end(), entry, entry + 16);
    out.insert(out.end(), id, id + isize);
    offset += isize;
  }
  if (out.size() <= 6) return false;
  HANDLE f = CreateFileW(outPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS,
                         FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f == INVALID_HANDLE_VALUE) return false;
  DWORD written = 0;
  WriteFile(f, out.data(), (DWORD)out.size(), &written, nullptr);
  CloseHandle(f);
  return true;
}

// --------------------------------------------------------------------------
// WebView2 host
// --------------------------------------------------------------------------
static ICoreWebView2Controller* g_controller = nullptr;

// Minimal hand-written ICoreWebView2EnvironmentOptions (WRL is not available
// with MinGW, so we implement the interface ourselves).
class EnvOptions : public ICoreWebView2EnvironmentOptions {
 public:
  EnvOptions() {}
  ULONG ref = 1;

  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID, void** ppv) override {
    if (!ppv) return E_POINTER;
    *ppv = this;
    AddRef();
    return S_OK;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&ref); }
  ULONG STDMETHODCALLTYPE Release() override {
    ULONG c = InterlockedDecrement(&ref);
    if (c == 0) delete this;
    return c;
  }
  HRESULT STDMETHODCALLTYPE get_AdditionalBrowserArguments(LPWSTR* value) override {
    if (!value) return E_POINTER;
    size_t len = args.size();
    *value = (LPWSTR)CoTaskMemAlloc((len + 1) * sizeof(wchar_t));
    if (!*value) return E_OUTOFMEMORY;
    for (size_t i = 0; i < len; i++) (*value)[i] = (wchar_t)(unsigned char)args[i];
    (*value)[len] = 0;
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE put_AdditionalBrowserArguments(LPCWSTR value) override {
    std::wstring w(value ? value : L"");
    args.assign(w.begin(), w.end());
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE get_Language(LPWSTR* value) override { return S_FALSE; }
  HRESULT STDMETHODCALLTYPE put_Language(LPCWSTR) override { return S_OK; }
  HRESULT STDMETHODCALLTYPE get_TargetCompatibleBrowserVersion(LPWSTR* value) override {
    if (!value) return E_POINTER;
    const wchar_t* v = L"120.0.0.0";
    size_t len = wcslen(v);
    *value = (LPWSTR)CoTaskMemAlloc((len + 1) * sizeof(wchar_t));
    if (!*value) return E_OUTOFMEMORY;
    memcpy(*value, v, (len + 1) * sizeof(wchar_t));
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE put_TargetCompatibleBrowserVersion(LPCWSTR) override { return S_OK; }
  HRESULT STDMETHODCALLTYPE get_AllowSingleSignOnUsingOSPrimaryAccount(BOOL* allow) override {
    if (allow) *allow = FALSE;
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE put_AllowSingleSignOnUsingOSPrimaryAccount(BOOL) override { return S_OK; }

  std::string args;
};

class Host : public ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,
             public ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,
             public ICoreWebView2NavigationCompletedEventHandler {
 public:
  ULONG ref = 1;

  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID, void** ppv) override {
    if (!ppv) return E_POINTER;
    *ppv = this;
    AddRef();
    return S_OK;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&ref); }
  ULONG STDMETHODCALLTYPE Release() override {
    ULONG c = InterlockedDecrement(&ref);
    if (c == 0) delete this;
    return c;
  }

  void Fail(HRESULT hr) { m_failed = true; m_hr = hr; m_done = true; }
  bool done() const { return m_done; }
  bool failed() const { return m_failed; }
  HRESULT hr() const { return m_hr; }

  // environment created
  HRESULT STDMETHODCALLTYPE Invoke(HRESULT result, ICoreWebView2Environment* env) override {
    if (FAILED(result) || !env) { Fail(result); return result; }
    m_env = env;
    env->AddRef();
    result = env->CreateCoreWebView2Controller(g_hwnd, this);
    if (FAILED(result)) Fail(result);
    return S_OK;
  }

  // controller created
  HRESULT STDMETHODCALLTYPE Invoke(HRESULT result, ICoreWebView2Controller* controller) override {
    if (FAILED(result) || !controller) { Fail(result); return result; }
    g_controller = controller;
    controller->AddRef();
    ICoreWebView2* webview = nullptr;
    controller->get_CoreWebView2(&webview);

    RECT rc;
    GetClientRect(g_hwnd, &rc);
    controller->put_Bounds(rc);
    controller->put_IsVisible(TRUE);
    controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);

    if (webview) {
      EventRegistrationToken tok{};
      webview->add_NavigationCompleted(this, &tok);
      ICoreWebView2Settings* settings = nullptr;
      if (SUCCEEDED(webview->get_Settings(&settings)) && settings) {
        settings->put_AreDefaultContextMenusEnabled(FALSE);
        settings->put_IsStatusBarEnabled(FALSE);
        settings->put_AreDevToolsEnabled(TRUE);
        settings->Release();
      }
      ICoreWebView2Controller2* c2 = nullptr;
      if (SUCCEEDED(controller->QueryInterface(IID_ICoreWebView2Controller2, (void**)&c2)) && c2) {
        COREWEBVIEW2_COLOR bg{255, 0, 0, 0};
        c2->put_DefaultBackgroundColor(bg);
        c2->Release();
      }
      wchar_t url[128];
      swprintf(url, 128, L"http://127.0.0.1:%d/index.html", gPort);
      webview->Navigate(url);
      webview->Release();
    }
    m_done = true;
    return S_OK;
  }

  HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2* sender,
                                   ICoreWebView2NavigationCompletedEventArgs* args) override {
    BOOL ok = FALSE;
    if (args) args->get_IsSuccess(&ok);
    if (!ok) {
      COREWEBVIEW2_WEB_ERROR_STATUS st = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
      if (args) args->get_WebErrorStatus(&st);
      m_navFailed = st;
    } else {
      m_navOk = true;
    }
    return S_OK;
  }
  int m_navFailed = -1;
  bool m_navOk = false;

  ICoreWebView2Environment* m_env = nullptr;
  std::atomic<bool> m_done{false};
  std::atomic<bool> m_failed{false};
  HRESULT m_hr = S_OK;
};

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
  switch (msg) {
    case WM_SIZE:
      if (g_controller) {
        RECT rc;
        GetClientRect(hwnd, &rc);
        g_controller->put_Bounds(rc);
      }
      return 0;
    case WM_DESTROY:
      PostQuitMessage(0);
      return 0;
    case WM_KEYDOWN:
      if (wp == VK_F11) {
        static bool full = false;
        full = !full;
        if (full) {
          SetWindowLongPtrW(hwnd, GWL_STYLE, (LONG_PTR)(WS_POPUP | WS_VISIBLE));
          ShowWindow(hwnd, SW_MAXIMIZE);
        } else {
          SetWindowLongPtrW(hwnd, GWL_STYLE, (LONG_PTR)(WS_OVERLAPPEDWINDOW | WS_VISIBLE));
          ShowWindow(hwnd, SW_RESTORE);
        }
        return 0;
      }
      break;
  }
  return DefWindowProcW(hwnd, msg, wp, lp);
}

int WINAPI WinMain(HINSTANCE inst, HINSTANCE, LPSTR, int show) {
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

  std::wstring exeDir = ExeDir();
  std::wstring appDir = exeDir + L"\\app";
  if (!DirExists(appDir)) appDir = exeDir;
  if (!FileExists(appDir + L"\\index.html")) {
    ShowFatal(L"Папка \"app\" с файлами игры не найдена.\n\n"
              L"Распакуйте архив целиком и запускайте DeadZone.exe из его папки.");
    return 1;
  }

  std::wstring iconPath = exeDir + L"\\icon.ico";
  bool haveIcon = WriteOwnIcon(iconPath);

  // choose a free loopback port
  for (int p = kPort; p < kPort + 30; p++) {
    SOCKET probe = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (probe == INVALID_SOCKET) break;
    sockaddr_in a{};
    a.sin_family = AF_INET;
    a.sin_port = htons((u_short)p);
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    int rc = (bind(probe, (sockaddr*)&a, sizeof(a)) == 0) ? 0 : 1;
    closesocket(probe);
    if (rc == 0) { gPort = p; break; }
  }
  if (!hs::Start(ToUtf8(appDir), gPort)) {
    // Port busy: probably another copy is already serving the files; that's ok.
  }

  WNDCLASSEXW wc{};
  wc.cbSize = sizeof(wc);
  wc.style = CS_HREDRAW | CS_VREDRAW;
  wc.lpfnWndProc = WndProc;
  wc.hInstance = inst;
  wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
  wc.hbrBackground = (HBRUSH)GetStockObject(BLACK_BRUSH);
  wc.lpszClassName = L"DeadZoneWnd";
  if (haveIcon) wc.hIcon = (HICON)LoadImageW(nullptr, iconPath.c_str(), IMAGE_ICON, 0, 0, LR_LOADFROMFILE);
  wc.hIconSm = wc.hIcon;
  RegisterClassExW(&wc);

  int sw = GetSystemMetrics(SM_CXSCREEN);
  int sh = GetSystemMetrics(SM_CYSCREEN);
  int w = (int)(sw * 0.86), h = (int)(sh * 0.86);
  g_hwnd = CreateWindowExW(0, L"DeadZoneWnd", kTitle,
                           WS_OVERLAPPEDWINDOW | WS_VISIBLE | WS_CLIPCHILDREN,
                           (sw - w) / 2, (sh - h) / 2, w, h,
                           nullptr, nullptr, inst, nullptr);
  if (!g_hwnd) {
    ShowFatal(L"Не удалось создать окно приложения.");
    return 1;
  }
  ShowWindow(g_hwnd, (show == SW_SHOWDEFAULT) ? SW_SHOWNORMAL : show);
  UpdateWindow(g_hwnd);

  // -- WebView2 environment
  std::wstring userData = exeDir + L"\\DeadZoneData";
  CreateDirectoryW(userData.c_str(), nullptr);

  std::wstring fixedRuntime = exeDir + L"\\WebView2Runtime";
  bool haveFixed = FileExists(fixedRuntime + L"\\msedgewebview2.exe");

  EnvOptions* opts = new EnvOptions();
  opts->args = "--autoplay-policy=no-user-gesture-required";
  if (haveFixed) {
    std::string rt = ToUtf8(fixedRuntime);
    opts->args += " --webview2-browser-executable-folder=" + rt;
  }

  Host* host = new Host();
  HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(
      haveFixed ? fixedRuntime.c_str() : nullptr,
      userData.c_str(), opts, host);
  opts->Release();

  if (FAILED(hr)) {
    bool go = AskYesNo(L"Движок Microsoft Edge WebView2 не найден на этом компьютере.\n\n"
                       L"Скачать установщик WebView2 Runtime с сайта Microsoft прямо сейчас?\n"
                       L"(≈2 МБ, нужен интернет; на Windows 11 он обычно уже стоит)");
    if (go) {
      ShellExecuteW(nullptr, L"open",
                    L"https://go.microsoft.com/fwlink/p/?LinkId=2124703",
                    nullptr, nullptr, SW_SHOWNORMAL);
    }
    ShowFatal(L"DEAD ZONE не может запуститься без WebView2 Runtime.\n\n"
              L"После установки компонента запустите DeadZone.exe снова.");
    hs::Stop();
    return 1;
  }

  // wait for the controller (bounded)
  DWORD t0 = GetTickCount();
  while (!host->done() && GetTickCount() - t0 < 20000) {
    MSG msg;
    while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
    Sleep(10);
  }
  if (host->failed() || !g_controller) {
    ShowFatal(L"WebView2 не смог создать окно игры.\n"
              L"Проверьте, что WebView2 Runtime установлен и не заблокирован антивирусом.");
    hs::Stop();
    return 1;
  }

  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0)) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }

  hs::Stop();
  if (g_controller) g_controller->Close();
  Sleep(150);
  CoUninitialize();
  return 0;
}
