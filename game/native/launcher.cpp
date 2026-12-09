// DEAD ZONE — native Windows launcher
// ---------------------------------------------------------------
//  * Built-in multi-threaded HTTP/1.1 server serves the game files from
//    "app\" next to DeadZone.exe — no Node, no Python, no admin rights.
//  * Microsoft Edge WebView2 window (Edge Chromium engine) with hardware
//    acceleration, mouse capture (Pointer Lock) and full-screen support.
//  * Every start-up stage is written to %LOCALAPPDATA%\DeadZone\launcher.log
//    so a failed launch always leaves a trace instead of a silent exit.
//  * If WebView2 cannot be used at all, the game is opened in the default
//    browser instead of showing "the program closed immediately".
//
//  Crash-safety notes (v1.1): we no longer implement
//  ICoreWebView2EnvironmentOptions ourselves. That hand-written object
//  returned `this` for every IID; Chromium queries it for newer
//  EnvironmentOptions interfaces and the call jumped past the end of the
//  vtable — an access violation ~1 s after start, i.e. the "game closes
//  after two seconds" report. We now pass nullptr (default options).
// ---------------------------------------------------------------
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <shellapi.h>
#include <objbase.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <string>
#include <vector>
#include <cwchar>
#include <cstdio>

#include "WebView2.h"
#include "http_server.h"

static HWND g_hwnd = nullptr;
static const int kPort = 57021;
static int gPort = kPort;
static const wchar_t* kTitle = L"DEAD ZONE";

static std::wstring gLogPath;
static std::wstring gUserDataDir;
static bool gLogReady = false;

static void LogLine(const char* text);
static void LogLine(const std::wstring& text);
static void LogHr(const char* what, HRESULT hr);

// --------------------------------------------------------------------------
// small helpers
// --------------------------------------------------------------------------
static std::string ToUtf8(const std::wstring& w) {
  if (w.empty()) return std::string();
  int len = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), nullptr, 0, nullptr, nullptr);
  std::string out(len, '\0');
  WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), &out[0], len, nullptr, nullptr);
  return out;
}

static std::wstring FromUtf8(const std::string& s) {
  if (s.empty()) return std::wstring();
  int len = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), nullptr, 0);
  std::wstring out(len, L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), &out[0], len);
  return out;
}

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

// Create every missing component of a directory path.
static void MakeDirs(const std::wstring& path) {
  std::wstring cur;
  for (size_t i = 0; i < path.size(); i++) {
    cur.push_back(path[i]);
    if (path[i] == L'\\' || path[i] == L'/') {
      if (cur.size() > 3) CreateDirectoryW(cur.c_str(), nullptr);
    }
  }
  CreateDirectoryW(path.c_str(), nullptr);
}

// --------------------------------------------------------------------------
// logging — %LOCALAPPDATA%\DeadZone\launcher.log (falls back to TEMP)
// --------------------------------------------------------------------------
static void LogInit() {
  wchar_t* base = nullptr;
  std::wstring dir;
  if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &base)) && base) {
    dir = base;
    CoTaskMemFree(base);
  }
  if (dir.empty()) {
    wchar_t tmp[MAX_PATH * 2];
    DWORD n = GetTempPathW(MAX_PATH * 2, tmp);
    dir.assign(tmp, n);
  }
  dir += L"\\DeadZone";
  MakeDirs(dir);
  gUserDataDir = dir + L"\\WebView2";
  MakeDirs(gUserDataDir);
  gLogPath = dir + L"\\launcher.log";

  // keep the log from growing forever
  HANDLE h = CreateFileW(gLogPath.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                         nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h != INVALID_HANDLE_VALUE) {
    LARGE_INTEGER sz{};
    if (GetFileSizeEx(h, &sz) && sz.QuadPart > 512 * 1024) {
      CloseHandle(h);
      DeleteFileW(gLogPath.c_str());
    } else {
      CloseHandle(h);
    }
  }
  gLogReady = true;
  LogLine("========== launcher start ==========");
}

static void LogLine(const char* text) {
  if (!gLogReady) return;
  std::string line;
  SYSTEMTIME st;
  GetLocalTime(&st);
  char stamp[64];
  snprintf(stamp, sizeof(stamp), "%02d:%02d:%02d.%03d ", st.wHour, st.wMinute,
           st.wSecond, st.wMilliseconds);
  line = stamp;
  line += text;
  line += "\r\n";
  HANDLE h = CreateFileW(gLogPath.c_str(), FILE_APPEND_DATA,
                         FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_ALWAYS,
                         FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return;
  DWORD written = 0;
  WriteFile(h, line.data(), (DWORD)line.size(), &written, nullptr);
  CloseHandle(h);
}

static void LogLine(const std::wstring& text) { LogLine(ToUtf8(text).c_str()); }

static void LogHr(const char* what, HRESULT hr) {
  char buf[256];
  snprintf(buf, sizeof(buf), "%s -> HRESULT 0x%08lX", what, (unsigned long)hr);
  LogLine(buf);
}

// --------------------------------------------------------------------------
// UI helpers
// --------------------------------------------------------------------------
static void ShowFatal(const wchar_t* msg) {
  LogLine(std::wstring(L"FATAL: ") + msg);
  MessageBoxW(nullptr, msg, L"DEAD ZONE — ошибка", MB_ICONERROR | MB_OK | MB_SETFOREGROUND);
}

static bool AskYesNo(const wchar_t* text) {
  return MessageBoxW(nullptr, text, L"DEAD ZONE",
                     MB_ICONQUESTION | MB_YESNO | MB_DEFBUTTON1) == IDYES;
}

static bool g_emergencyBrowserMode = false;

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
  DWORD offset = 6 + (DWORD)count * 16;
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
    memcpy(entry, e, 8);
    *(DWORD*)(entry + 8) = isize;
    *(DWORD*)(entry + 12) = offset;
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
// COM handler base: strict QueryInterface (our old bug was an "anything goes"
// QI) and reference counting that is safe against early Release().
// --------------------------------------------------------------------------
template <class I, const IID* IIDV>
class HandlerBase : public I {
 public:
  HandlerBase() : m_ref(1) {}
  virtual ~HandlerBase() {}

  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
    if (!ppv) return E_POINTER;
    *ppv = nullptr;
    if (riid == IID_IUnknown || riid == *IIDV) {
      *ppv = static_cast<I*>(this);
      AddRef();
      return S_OK;
    }
    return E_NOINTERFACE;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&m_ref); }
  ULONG STDMETHODCALLTYPE Release() override {
    ULONG c = InterlockedDecrement(&m_ref);
    if (c == 0) delete this;
    return c;
  }

 private:
  LONG m_ref;
};

// --------------------------------------------------------------------------
// Injected bootstrap script (runs in the page before any game code).
//  - shows a visible overlay if the game throws, returns a remote message
//    about a missing WebGL2 context, or never finishes loading;
//  - forwards errors to the host through window.chrome.webview.postMessage.
// --------------------------------------------------------------------------
static const wchar_t* kBootstrapScript = LR"JS(
(function () {
  if (window.__dzBootstrap) return;
  window.__dzBootstrap = true;

  function send(payload) {
    try {
      payload.kind = payload.kind || 'log';
      if (window.chrome && window.chrome.webview) {
        window.chrome.webview.postMessage(JSON.stringify(payload));
      }
      console.log('[DZ] ' + JSON.stringify(payload));
    } catch (e) {}
  }

  function overlay(title, detail) {
    try {
      var el = document.getElementById('dz-fatal');
      if (!el) {
        el = document.createElement('div');
        el.id = 'dz-fatal';
        el.setAttribute('style', [
          'position:fixed','inset:0','z-index:2147483647',
          'background:rgba(6,8,6,0.94)','color:#d8ffd8',
          'font:14px/1.55 Consolas,monospace','padding:40px',
          'white-space:pre-wrap','overflow:auto','text-align:left'
        ].join(';'));
        (document.body || document.documentElement).appendChild(el);
      }
      el.textContent = 'DEAD ZONE — ОШИБКА\n\n' + title + '\n\n' + (detail || '') +
        '\n\nПодробный отчёт: %LOCALAPPDATA%\\DeadZone\\launcher.log';
    } catch (e) {}
  }
  window.__dzFatal = overlay;

  window.addEventListener('error', function (ev) {
    var d = (ev.error && ev.error.stack) ? ev.error.stack : ev.message;
    var where = (ev.filename || '') + ':' + (ev.lineno || 0);
    overlay('Скрипт игры упал: ' + where, d);
    send({ kind: 'error', message: String(ev.message), where: where, stack: String(d) });
  }, true);

  window.addEventListener('unhandledrejection', function (ev) {
    var r = ev.reason;
    var d = (r && r.stack) ? r.stack : String(r);
    send({ kind: 'error', message: 'unhandled rejection', where: 'promise', stack: String(d) });
  }, true);

  var origError = console.error;
  console.error = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) {
      var a = arguments[i];
      parts.push(a && a.stack ? a.stack : (typeof a === 'object' ? JSON.stringify(a) : String(a)));
    }
    send({ kind: 'console', message: parts.join(' ') });
    return origError.apply(console, arguments);
  };

  // Log every network failure: this is how a "models never load" report
  // becomes an exact URL + status code in launcher.log.
  window.addEventListener('error', function (ev) {
    var t = ev.target;
    if (t && (t.tagName === 'SCRIPT' || t.tagName === 'LINK' || t.tagName === 'IMG' ||
              t.tagName === 'VIDEO' || t.tagName === 'AUDIO')) {
      send({ kind: 'resource', message: (t.currentSrc || t.src || t.href || t.tagName),
             where: 'tag=' + t.tagName });
    }
  }, true);
  if (window.fetch && !window.__dzFetchWrapped) {
    window.__dzFetchWrapped = true;
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = (typeof input === 'string') ? input : (input && input.url);
      return origFetch(input, init).then(function (res) {
        if (!res.ok) send({ kind: 'http', message: String(url), where: 'status ' + res.status });
        return res;
      }, function (err) {
        send({ kind: 'http', message: String(url), where: 'network error ' + (err && err.message) });
        throw err;
      });
    };
  }

  // WebGL2 must exist, otherwise three.js throws inside its constructor.
  window.__dzHasWebGL2 = (function () {
    try {
      var c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch (e) { return false; }
  })();
  if (!window.__dzHasWebGL2) {
    send({ kind: 'nowebgl', message: 'no WebGL context' });
    overlay('Браузерный движок не смог создать WebGL-контекст.',
      'Скорее всего видеокарта или драйвер заблокированы. Попробуйте обновить драйвер видеокарты.');
  }

  // If the loading screen is still there after 45 s, show its text on top.
  setTimeout(function () {
    var loading = document.getElementById('loading');
    if (loading && !loading.classList.contains('hidden')) {
      var t = document.getElementById('load-text');
      send({ kind: 'stuck', message: t ? t.textContent : 'loading' });
    }
  }, 45000);

  send({ kind: 'ready', message: 'bootstrap installed',
         where: (typeof location !== 'undefined' ? location.href : '') });
})();
)JS";

// --------------------------------------------------------------------------
// WebView2 host
// --------------------------------------------------------------------------
static ICoreWebView2Controller* g_controller = nullptr;
static ICoreWebView2Environment* g_env = nullptr;

class EnvHandler : public HandlerBase<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,
                          &IID_ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler> {
 public:
  HANDLE doneEvent = nullptr;
  HRESULT result = E_FAIL;
  ICoreWebView2Environment* env = nullptr;

  HRESULT STDMETHODCALLTYPE Invoke(HRESULT hr, ICoreWebView2Environment* e) override {
    result = hr;
    env = e;
    if (env) env->AddRef();
    LogHr("CreateCoreWebView2EnvironmentWithOptions callback", hr);
    if (doneEvent) SetEvent(doneEvent);
    return S_OK;
  }
};

class ControllerHandler : public HandlerBase<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,
                          &IID_ICoreWebView2CreateCoreWebView2ControllerCompletedHandler> {
 public:
  HANDLE doneEvent = nullptr;
  HRESULT result = E_FAIL;
  ICoreWebView2Controller* controller = nullptr;

  HRESULT STDMETHODCALLTYPE Invoke(HRESULT hr, ICoreWebView2Controller* c) override {
    result = hr;
    controller = c;
    if (controller) controller->AddRef();
    LogHr("CreateCoreWebView2Controller callback", hr);
    if (doneEvent) SetEvent(doneEvent);
    return S_OK;
  }
};

class ScriptHandler : public HandlerBase<ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler,
                          &IID_ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler> {
 public:
  HRESULT STDMETHODCALLTYPE Invoke(HRESULT hr, LPCWSTR) override {
    LogHr("AddScriptToExecuteOnDocumentCreated", hr);
    return S_OK;
  }
};

// Receives JSON strings posted by the injected bootstrap script.
class MessageHandler : public HandlerBase<ICoreWebView2WebMessageReceivedEventHandler,
                          &IID_ICoreWebView2WebMessageReceivedEventHandler> {
 public:
  HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2*,
                                   ICoreWebView2WebMessageReceivedEventArgs* args) override {
    LPWSTR msg = nullptr;
    if (!args || FAILED(args->get_WebMessageAsJson(&msg)) || !msg) return S_OK;
    std::wstring text(msg);
    CoTaskMemFree(msg);
    LogLine(std::wstring(L"[page] ") + text);
    return S_OK;
  }
};

// Logs page loads / navigation failures.
class NavHandler
    : public HandlerBase<ICoreWebView2NavigationCompletedEventHandler,
                         &IID_ICoreWebView2NavigationCompletedEventHandler> {
 public:
  HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2*,
                                   ICoreWebView2NavigationCompletedEventArgs* args) override {
    BOOL ok = FALSE;
    if (args) args->get_IsSuccess(&ok);
    if (ok) { LogLine("navigation completed OK"); return S_OK; }
    COREWEBVIEW2_WEB_ERROR_STATUS st = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
    if (args) args->get_WebErrorStatus(&st);
    char buf[128];
    snprintf(buf, sizeof(buf), "navigation FAILED, status=%d", (int)st);
    LogLine(buf);
    return S_OK;
  }
};

// Reports a dead renderer/browser process instead of a silent white window.
class ProcessFailedHandler : public HandlerBase<ICoreWebView2ProcessFailedEventHandler,
                          &IID_ICoreWebView2ProcessFailedEventHandler> {
 public:
  HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2*,
                                   ICoreWebView2ProcessFailedEventArgs* args) override {
    COREWEBVIEW2_PROCESS_FAILED_KIND kind = COREWEBVIEW2_PROCESS_FAILED_KIND_UNKNOWN_PROCESS_EXITED;
    if (args) args->get_ProcessFailedKind(&kind);
    char buf[160];
    snprintf(buf, sizeof(buf), "ProcessFailed, kind=%d", (int)kind);
    LogLine(buf);
    PostMessageW(g_hwnd, WM_APP + 1, (WPARAM)kind, 0);
    return S_OK;
  }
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
    case WM_CLOSE:
      DestroyWindow(hwnd);
      return 0;
    case WM_APP + 1: {
      int kind = (int)wp;
      wchar_t text[900];
      swprintf(text, 900,
               L"Движок игры (процесс WebView2) аварийно завершился.\n\n"
               L"Код причины: %d\n\n"
               L"Что можно сделать:\n"
               L"  • запустить DeadZone.exe ещё раз;\n"
               L"  • обновить драйвер видеокарты;\n"
               L"  • запустить с параметром --browser, чтобы играть в браузере.\n\n"
               L"Подробный отчёт: %%LOCALAPPDATA%%\\DeadZone\\launcher.log",
               kind);
      MessageBoxW(hwnd, text, L"DEAD ZONE", MB_ICONERROR | MB_OK | MB_SETFOREGROUND);
      DestroyWindow(hwnd);
      return 0;
    }
    case WM_KEYDOWN:
      if (wp == VK_F11) {
        static bool full = false;
        static WINDOWPLACEMENT saved{};
        static LONG_PTR savedStyle = WS_OVERLAPPEDWINDOW | WS_VISIBLE;
        full = !full;
        if (full) {
          savedStyle = GetWindowLongPtrW(hwnd, GWL_STYLE);
          saved.length = sizeof(saved);
          GetWindowPlacement(hwnd, &saved);
          MONITORINFO mi{sizeof(mi)};
          if (GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mi)) {
            SetWindowLongPtrW(hwnd, GWL_STYLE, (LONG_PTR)(WS_POPUP | WS_VISIBLE));
            SetWindowPos(hwnd, HWND_TOP, mi.rcMonitor.left, mi.rcMonitor.top,
                         mi.rcMonitor.right - mi.rcMonitor.left,
                         mi.rcMonitor.bottom - mi.rcMonitor.top,
                         SWP_FRAMECHANGED | SWP_NOOWNERZORDER);
          }
        } else {
          SetWindowLongPtrW(hwnd, GWL_STYLE, savedStyle);
          SetWindowPlacement(hwnd, &saved);
          SetWindowPos(hwnd, nullptr, 0, 0, 0, 0,
                       SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER);
        }
        return 0;
      }
      break;
  }
  return DefWindowProcW(hwnd, msg, wp, lp);
}

// Run the game in the user's default browser (last-resort fallback).
static void OpenInBrowser() {
  wchar_t url[160];
  swprintf(url, 160, L"http://127.0.0.1:%d/index.html", gPort);
  LogLine(std::wstring(L"opening default browser at ") + url);
  ShellExecuteW(nullptr, L"open", url, nullptr, nullptr, SW_SHOWNORMAL);
  g_emergencyBrowserMode = true;
}

// --------------------------------------------------------------------------
// Unhandled exceptions: /analyze-style silent death is not acceptable.
// --------------------------------------------------------------------------
static LONG WINAPI CrashFilter(EXCEPTION_POINTERS* info) {
  char buf[256];
  DWORD code = info && info->ExceptionRecord ? info->ExceptionRecord->ExceptionCode : 0;
  void* addr = info && info->ExceptionRecord ? info->ExceptionRecord->ExceptionAddress : nullptr;
  snprintf(buf, sizeof(buf), "UNHANDLED EXCEPTION code=0x%08lX at %p", (unsigned long)code, addr);
  LogLine(buf);
  return EXCEPTION_EXECUTE_HANDLER;
}

static void OpenInBrowser();

static bool HasArg(const wchar_t* what) {
  int argc = 0;
  LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  bool found = false;
  for (int i = 1; i < argc && !found; i++) {
    if (_wcsicmp(argv[i], what) == 0) found = true;
  }
  if (argv) LocalFree(argv);
  return found;
}

int WINAPI WinMain(HINSTANCE inst, HINSTANCE, LPSTR, int show) {
  SetUnhandledExceptionFilter(CrashFilter);
  LogInit();

  if (!SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) {
    SetProcessDPIAware();
  }

  HRESULT hrCo = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  LogHr("CoInitializeEx", hrCo);

  std::wstring exeDir = ExeDir();
  LogLine(L"exe dir: " + exeDir);

  std::wstring appDir = exeDir + L"\\app";
  if (!DirExists(appDir)) appDir = exeDir;
  if (!FileExists(appDir + L"\\index.html")) {
    ShowFatal(L"Папка \"app\" с файлами игры не найдена.\n\n"
              L"Распакуйте архив целиком и запускайте DeadZone.exe из его папки.");
    return 1;
  }
  LogLine(L"app dir: " + appDir);

  std::wstring iconPath = exeDir + L"\\icon.ico";
  bool haveIcon = WriteOwnIcon(iconPath);

  const bool forceBrowser = HasArg(L"--browser");

  // ---- choose a free loopback port and start the HTTP server -------------
  bool serverUp = false;
  for (int p = kPort; p < kPort + 40 && !serverUp; p++) {
    if (hs::Start(ToUtf8(appDir), p)) { serverUp = true; gPort = hs::Port(); }
  }
  char portBuf[96];
  if (!serverUp) {
    snprintf(portBuf, sizeof(portBuf), "WARNING: HTTP server failed on ports %d..%d", kPort, kPort + 39);
    LogLine(portBuf);
  } else {
    snprintf(portBuf, sizeof(portBuf), "http server on 127.0.0.1:%d", gPort);
    LogLine(portBuf);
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
  int w = (int)(sw * 0.90), h = (int)(sh * 0.90);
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

  if (forceBrowser) {
    LogLine("--browser requested");
    OpenInBrowser();
    MessageBoxW(nullptr,
                L"Игра открыта в браузере (ключ --browser).\n\n"
                L"Не закрывайте это окно, пока играете: оно раздаёт файлы игры.",
                L"DEAD ZONE", MB_ICONINFORMATION | MB_OK | MB_SETFOREGROUND);
    MSG m;
    while (GetMessageW(&m, nullptr, 0, 0)) {
      TranslateMessage(&m);
      DispatchMessageW(&m);
    }
    hs::Stop();
    return 0;
  }

  // ---- WebView2 environment (default options: no custom COM object) ------
  std::wstring fixedRuntime = exeDir + L"\\WebView2Runtime";
  bool haveFixed = FileExists(fixedRuntime + L"\\msedgewebview2.exe");
  LogLine(haveFixed ? L"fixed WebView2 runtime found" : L"using installed WebView2 runtime");
  LogLine(L"user data folder: " + gUserDataDir);

  EnvHandler* envHandler = new EnvHandler();
  envHandler->doneEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);

  HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(
      haveFixed ? fixedRuntime.c_str() : nullptr,
      gUserDataDir.c_str(), nullptr, envHandler);
  LogHr("CreateCoreWebView2EnvironmentWithOptions", hr);

  if (SUCCEEDED(hr)) {
    // Pump messages while the runtime spins up its browser processes.
    DWORD t0 = GetTickCount();
    while (WaitForSingleObject(envHandler->doneEvent, 20) == WAIT_TIMEOUT) {
      MSG msg;
      while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
      }
      if (GetTickCount() - t0 > 60000) { LogLine("timeout waiting for environment"); break; }
    }
    if (SUCCEEDED(envHandler->result) && envHandler->env) {
      hr = S_OK;
      g_env = envHandler->env;
      envHandler->env = nullptr;
    } else {
      hr = envHandler->result;
    }
  }
  if (envHandler->env) envHandler->env->Release();
  if (envHandler->doneEvent) CloseHandle(envHandler->doneEvent);
  envHandler->Release();

  if (FAILED(hr) || !g_env) {
    char buf[160];
    snprintf(buf, sizeof(buf), "environment unavailable, hr=0x%08lX", (unsigned long)hr);
    LogLine(buf);

    bool go = AskYesNo(
        L"Движок Microsoft Edge WebView2 не найден или не запускается на этом компьютере.\n\n"
        L"Вариант 1 — скачать установщик WebView2 Runtime с сайта Microsoft (≈2 МБ).\n"
        L"Вариант 2 — открыть игру в обычном браузере (Chrome/Edge/Firefox).\n\n"
        L"Скачать установщик сейчас? (Нет = открыть игру в браузере)");
    if (go) {
      ShellExecuteW(nullptr, L"open",
                    L"https://go.microsoft.com/fwlink/p/?LinkId=2124703",
                    nullptr, nullptr, SW_SHOWNORMAL);
      MessageBoxW(nullptr,
                  L"После установки WebView2 Runtime запустите DeadZone.exe снова.\n\n"
                  L"Если установка не помогла — игра откроется в браузере при следующем "
                  L"запуске (нажмите «Нет» в этом окне).",
                  L"DEAD ZONE", MB_ICONINFORMATION | MB_OK | MB_SETFOREGROUND);
      hs::Stop();
      return 1;
    }
    OpenInBrowser();
    // Keep the process alive so the tiny HTTP server keeps serving the game.
    MessageBoxW(nullptr,
                L"Игра открыта в браузере.\n\n"
                L"Не закрывайте это окно, пока играете — оно работает как локальный "
                L"сервер с файлами игры.\n\n"
                L"Нажмите «ОК», чтобы играть, или закройте окно, чтобы завершить.",
                L"DEAD ZONE", MB_ICONINFORMATION | MB_OK | MB_SETFOREGROUND);
    MSG msg;
    while (GetMessageW(&msg, nullptr, 0, 0)) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
    hs::Stop();
    return 0;
  }

  // ---- controller -------------------------------------------------------
  ControllerHandler* ctrlHandler = new ControllerHandler();
  ctrlHandler->doneEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
  hr = g_env->CreateCoreWebView2Controller(g_hwnd, ctrlHandler);
  LogHr("CreateCoreWebView2Controller", hr);
  if (SUCCEEDED(hr)) {
    DWORD t0 = GetTickCount();
    while (WaitForSingleObject(ctrlHandler->doneEvent, 20) == WAIT_TIMEOUT) {
      MSG msg;
      while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
      }
      if (GetTickCount() - t0 > 30000) { LogLine("timeout waiting for controller"); break; }
    }
  }
  ICoreWebView2* webview = nullptr;
  if (SUCCEEDED(ctrlHandler->result) && ctrlHandler->controller) {
    g_controller = ctrlHandler->controller;
    ctrlHandler->controller = nullptr;
    g_controller->get_CoreWebView2(&webview);
  }
  if (ctrlHandler->controller) ctrlHandler->controller->Release();
  if (ctrlHandler->doneEvent) CloseHandle(ctrlHandler->doneEvent);
  ctrlHandler->Release();

  if (!g_controller || !webview) {
    LogLine("controller creation failed, falling back to the default browser");
    OpenInBrowser();
    MessageBoxW(nullptr,
                L"Не удалось создать окно встроенного движка — игра открыта в браузере.\n\n"
                L"Не закрывайте это окно, пока играете: оно раздаёт файлы игры.",
                L"DEAD ZONE", MB_ICONINFORMATION | MB_OK | MB_SETFOREGROUND);
    MSG msg;
    while (GetMessageW(&msg, nullptr, 0, 0)) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
    hs::Stop();
    return 0;
  }

  RECT rc;
  GetClientRect(g_hwnd, &rc);
  g_controller->put_Bounds(rc);
  g_controller->put_IsVisible(TRUE);

  ICoreWebView2Settings* settings = nullptr;
  if (SUCCEEDED(webview->get_Settings(&settings)) && settings) {
    settings->put_AreDefaultContextMenusEnabled(FALSE);
    settings->put_IsStatusBarEnabled(FALSE);
    settings->put_AreDevToolsEnabled(TRUE);
    settings->put_IsScriptEnabled(TRUE);
    settings->put_AreDefaultScriptDialogsEnabled(TRUE);
    settings->Release();
  }
  ICoreWebView2Controller2* c2 = nullptr;
  if (SUCCEEDED(g_controller->QueryInterface(IID_ICoreWebView2Controller2, (void**)&c2)) && c2) {
    COREWEBVIEW2_COLOR bg{255, 12, 14, 12};
    c2->put_DefaultBackgroundColor(bg);
    c2->Release();
  }

  // Diagnostics wiring: page errors, dead processes, browser exits.
  EventRegistrationToken tok{};
  MessageHandler* msgHandler = new MessageHandler();
  webview->add_WebMessageReceived(msgHandler, &tok);
  msgHandler->Release();

  ProcessFailedHandler* pfHandler = new ProcessFailedHandler();
  webview->add_ProcessFailed(pfHandler, &tok);
  pfHandler->Release();

  NavHandler* navHandler = new NavHandler();
  webview->add_NavigationCompleted(navHandler, &tok);
  navHandler->Release();

  ScriptHandler* sh1 = new ScriptHandler();
  webview->AddScriptToExecuteOnDocumentCreated(kBootstrapScript, sh1);
  sh1->Release();

  // Permissions: pointer lock, fullscreen video, autoplay without a gesture.
  ICoreWebView2Settings* s2 = nullptr;
  if (SUCCEEDED(webview->get_Settings(&s2)) && s2) {
    ICoreWebView2Settings3* s3 = nullptr;
    if (SUCCEEDED(s2->QueryInterface(IID_ICoreWebView2Settings3, (void**)&s3)) && s3) {
      s3->put_AreBrowserAcceleratorKeysEnabled(FALSE);
      s3->Release();
    }
    s2->Release();
  }

  // Preferred path: let WebView2 read the files itself through a virtual host
  // mapping. Chromium handles the (possibly non-ASCII) path natively, so it
  // works even where our own HTTP server cannot read the folder.
  bool mapped = false;
  wchar_t url[180];
  ICoreWebView2_3* wv3 = nullptr;
  if (SUCCEEDED(webview->QueryInterface(IID_ICoreWebView2_3, (void**)&wv3)) && wv3) {
    hr = wv3->SetVirtualHostNameToFolderMapping(
        L"deadzone.local", appDir.c_str(), COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW);
    LogHr("SetVirtualHostNameToFolderMapping", hr);
    mapped = SUCCEEDED(hr);
    wv3->Release();
  } else {
    LogLine("ICoreWebView2_3 unavailable (old runtime): using the built-in HTTP server");
  }

  if (mapped) {
    swprintf(url, 180, L"https://deadzone.local/index.html");
  } else if (serverUp) {
    swprintf(url, 180, L"http://127.0.0.1:%d/index.html", gPort);
  } else {
    swprintf(url, 180, L"about:blank");
  }
  LogLine(std::wstring(L"navigating to ") + url);
  hr = webview->Navigate(url);
  LogHr("Navigate", hr);
  if (!mapped && !serverUp) {
    MessageBoxW(g_hwnd,
                L"Не удалось подготовить файлы игры: и виртуальный хост WebView2, и встроенный "
                L"сервер недоступны.\n\nСмотрите лог: %LOCALAPPDATA%\\DeadZone\\launcher.log",
                L"DEAD ZONE", MB_ICONERROR | MB_OK | MB_SETFOREGROUND);
  }

  g_controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
  webview->Release();

  LogLine("entering message loop");
  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0)) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }
  LogLine("message loop finished");

  hs::Stop();
  if (g_controller) { g_controller->Close(); g_controller->Release(); g_controller = nullptr; }
  if (g_env) { g_env->Release(); g_env = nullptr; }
  Sleep(150);
  if (SUCCEEDED(hrCo)) CoUninitialize();
  LogLine("exit");
  return 0;
}
