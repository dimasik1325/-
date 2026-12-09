// Minimal, portable HTTP/1.1 static file server used by the DEAD ZONE launcher.
// Works on Win32 (Winsock2) and POSIX (for host-side testing).
#pragma once

#include <string>
#include <vector>
#include <thread>
#include <atomic>
#include <cstring>
#include <cstdio>
#include <fstream>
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

inline void ServeFile(hs_socket s, const std::string& full, const std::string& urlPath) {
  std::ifstream f(full.c_str(), std::ios::binary);
  if (!f.good()) { SendText(s, "404 Not Found", "text/plain", "Not found"); return; }
  f.seekg(0, std::ios::end);
  std::streamoff size = f.tellg();
  f.seekg(0, std::ios::beg);

  char hdr[512];
  long long sz = (long long)size;
  int n = snprintf(hdr, sizeof(hdr),
                   "HTTP/1.1 200 OK\r\nContent-Type: %s\r\nContent-Length: %lld\r\n"
                   "Cache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\n"
                   "Connection: close\r\n\r\n",
                   MimeFor(urlPath), sz);
  SendAll(s, hdr, (size_t)n);

  std::vector<char> buf(256 * 1024);
  while (f.good()) {
    f.read(buf.data(), (std::streamsize)buf.size());
    std::streamsize got = f.gcount();
    if (got <= 0) break;
    SendAll(s, buf.data(), (size_t)got);
  }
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

}  // namespace hs
