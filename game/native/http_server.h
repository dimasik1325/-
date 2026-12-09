// Minimal, portable HTTP/1.1 static file server used by the DEAD ZONE launcher.
// Works on Win32 (Winsock2) and POSIX (for host-side testing).
#pragma once

#include <string>
#include <vector>
#include <thread>
#include <atomic>
#include <cstring>
#include <cstdio>
#include <iterator>

#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
typedef SOCKET hs_socket;
#define HS_INVALID INVALID_SOCKET
#define hs_close closesocket
#else
#include <sys/socket.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <arpa/inet.h>
#include <unistd.h>
typedef int hs_socket;
#define HS_INVALID (-1)
#define hs_close close
#endif

namespace hs {

static std::string g_root;                 // document root, no trailing slash
static std::atomic<bool> g_running{false};
static hs_socket g_listen = HS_INVALID;
static int g_port = 0;

inline const char* MimeFor(const std::string& path) {
  auto ends = [&](const char* ext) {
    size_t l = strlen(ext);
    if (path.size() < l) return false;
#ifdef _WIN32
    return _stricmp(path.c_str() + path.size() - l, ext) == 0;
#else
    return strcasecmp(path.c_str() + path.size() - l, ext) == 0;
#endif
  };
  if (ends(".html")) return "text/html; charset=utf-8";
  if (ends(".js"))   return "text/javascript; charset=utf-8";
  if (ends(".css"))  return "text/css; charset=utf-8";
  if (ends(".glb"))  return "model/gltf-binary";
  if (ends(".gltf")) return "model/gltf+json";
  if (ends(".png"))  return "image/png";
  if (ends(".jpg") || ends(".jpeg")) return "image/jpeg";
  if (ends(".webp")) return "image/webp";
  if (ends(".svg"))  return "image/svg+xml";
  if (ends(".json")) return "application/json";
  if (ends(".ico"))  return "image/x-icon";
  if (ends(".woff2")) return "font/woff2";
  return "application/octet-stream";
}

inline std::string UrlDecode(const std::string& in) {
  std::string out;
  out.reserve(in.size());
  for (size_t i = 0; i < in.size(); i++) {
    if (in[i] == '%' && i + 2 < in.size()) {
      auto hex = [](char c) -> int {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
      };
      int h = hex(in[i + 1]), l = hex(in[i + 2]);
      if (h >= 0 && l >= 0) { out.push_back((char)(h * 16 + l)); i += 2; continue; }
    }
    out.push_back(in[i]);
  }
  return out;
}

inline void SendAll(hs_socket s, const char* data, size_t len) {
  size_t sent = 0;
  while (sent < len) {
    size_t chunk = (len - sent > 65536) ? 65536 : (len - sent);
#ifdef _WIN32
    int n = send(s, data + sent, (int)chunk, 0);
#else
    ssize_t n = send(s, data + sent, chunk, 0);
#endif
    if (n <= 0) return;
    sent += (size_t)n;
  }
}

inline void SendText(hs_socket s, const char* status, const char* ctype, const char* body) {
  char hdr[512];
  int n = snprintf(hdr, sizeof(hdr),
                   "HTTP/1.1 %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\n"
                   "Access-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",
                   status, ctype, strlen(body));
  SendAll(s, hdr, (size_t)n);
  SendAll(s, body, strlen(body));
}

// Open a file for reading. On Windows we go through the wide-char API: the
// document root may contain non-ASCII characters (e.g. C:\Users\Иван\...),
// and a narrow std::fopen/ifstream would fail on such a path, which shows up
// as "assets never load".
inline void* OpenForRead(const std::string& full, long long* outSize) {
#ifdef _WIN32
  int wlen = MultiByteToWideChar(CP_UTF8, 0, full.c_str(), (int)full.size(), nullptr, 0);
  std::wstring wide(wlen > 0 ? wlen : 0, L'\0');
  if (wlen > 0) MultiByteToWideChar(CP_UTF8, 0, full.c_str(), (int)full.size(), &wide[0], wlen);
  HANDLE h = CreateFileW(wide.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                         nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return nullptr;
  LARGE_INTEGER sz{};
  GetFileSizeEx(h, &sz);
  *outSize = (long long)sz.QuadPart;
  return (void*)h;
#else
  FILE* f = fopen(full.c_str(), "rb");
  if (!f) return nullptr;
  fseek(f, 0, SEEK_END);
  *outSize = (long long)ftell(f);
  fseek(f, 0, SEEK_SET);
  return (void*)f;
#endif
}

inline void CloseRead(void* fp) {
#ifdef _WIN32
  CloseHandle((HANDLE)fp);
#else
  fclose((FILE*)fp);
#endif
}

inline size_t ReadChunk(void* fp, char* buf, size_t want) {
#ifdef _WIN32
  DWORD got = 0;
  if (!ReadFile((HANDLE)fp, buf, (DWORD)want, &got, nullptr)) return 0;
  return (size_t)got;
#else
  return fread(buf, 1, want, (FILE*)fp);
#endif
}

inline bool PathIsDir(const std::string& full) {
#ifdef _WIN32
  int wlen = MultiByteToWideChar(CP_UTF8, 0, full.c_str(), (int)full.size(), nullptr, 0);
  std::wstring wide(wlen > 0 ? wlen : 0, L'\0');
  if (wlen > 0) MultiByteToWideChar(CP_UTF8, 0, full.c_str(), (int)full.size(), &wide[0], wlen);
  DWORD a = GetFileAttributesW(wide.c_str());
  return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY);
#else
  return false;
#endif
}

inline void ServeFile(hs_socket s, const std::string& fullPath, const std::string& urlPath) {
  std::string full = fullPath;
#ifdef _WIN32
  // a request for a directory serves its index.html
  if (PathIsDir(full)) {
    if (!full.empty() && full.back() != '\\' && full.back() != '/') full += "\\";
    full += "index.html";
  }
#endif
  long long size = 0;
  void* fp = OpenForRead(full, &size);
  if (!fp) { SendText(s, "404 Not Found", "text/plain", "Not found"); return; }

  char hdr[512];
  long long sz = (long long)size;
  int n = snprintf(hdr, sizeof(hdr),
                   "HTTP/1.1 200 OK\r\nContent-Type: %s\r\nContent-Length: %lld\r\n"
                   "Cache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\n"
                   "Connection: close\r\n\r\n",
                   MimeFor(urlPath), sz);
  SendAll(s, hdr, (size_t)n);

  std::vector<char> buf(256 * 1024);
  long long sent = 0;
  while (sent < sz) {
    size_t got = ReadChunk(fp, buf.data(), buf.size());
    if (got == 0) break;
    SendAll(s, buf.data(), got);
    sent += (long long)got;
  }
  CloseRead(fp);
}

inline void HandleClient(hs_socket client) {
  std::string req;
  char tmp[4096];
  while (req.find("\r\n\r\n") == std::string::npos && req.size() < 65536) {
#ifdef _WIN32
    int n = recv(client, tmp, sizeof(tmp), 0);
#else
    ssize_t n = recv(client, tmp, sizeof(tmp), 0);
#endif
    if (n <= 0) { hs_close(client); return; }
    req.append(tmp, (size_t)n);
  }

  std::string path = "/index.html";
  size_t sp1 = req.find(' ');
  if (sp1 != std::string::npos) {
    size_t sp2 = req.find(' ', sp1 + 1);
    if (sp2 != std::string::npos) path = req.substr(sp1 + 1, sp2 - sp1 - 1);
  }
  size_t q = path.find('?');
  if (q != std::string::npos) path = path.substr(0, q);
  path = UrlDecode(path);
  if (path.empty() || path == "/") path = "/index.html";
  if (path[0] != '/') path = "/" + path;

  if (path.find("..") != std::string::npos) {
    SendText(client, "403 Forbidden", "text/plain", "Forbidden");
    hs_close(client);
    return;
  }

  std::string full = g_root + path;
#ifdef _WIN32
  for (auto& c : full) if (c == '/') c = '\\';   // tolerate either separator
#endif
  ServeFile(client, full, path);
  hs_close(client);
}

inline bool Start(const std::string& root, int port) {
  g_root = root;
  if (!g_root.empty() && (g_root.back() == '/' || g_root.back() == '\\')) g_root.pop_back();

#ifdef _WIN32
  WSADATA wsa;
  if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return false;
#endif
  g_listen = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
  if (g_listen == HS_INVALID) return false;

  int reuse = 1;
  setsockopt(g_listen, SOL_SOCKET, SO_REUSEADDR, (const char*)&reuse, sizeof(reuse));

  sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_port = htons((unsigned short)port);
  addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (bind(g_listen, (sockaddr*)&addr, sizeof(addr)) != 0) {
    hs_close(g_listen);
    g_listen = HS_INVALID;
    return false;
  }
  if (listen(g_listen, 128) != 0) return false;

  // Report the port actually bound (lets the launcher detect an occupied port).
  {
    sockaddr_in got{};
    socklen_t gl = sizeof(got);
    if (getsockname(g_listen, (sockaddr*)&got, &gl) == 0) g_port = ntohs(got.sin_port);
    else g_port = port;
  }

  g_running = true;
  std::thread([]() {
    while (g_running) {
      hs_socket c = accept(g_listen, nullptr, nullptr);
      if (c == HS_INVALID) break;
      std::thread(HandleClient, c).detach();
    }
  }).detach();
  return true;
}

inline void Stop() {
  g_running = false;
  if (g_listen != HS_INVALID) { hs_close(g_listen); g_listen = HS_INVALID; }
#ifdef _WIN32
  WSACleanup();
#endif
}

inline int Port() { return g_port; }

}  // namespace hs
