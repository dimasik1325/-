#!/usr/bin/env bash
# Build the Windows release of DEAD ZONE.
# Requires: zig (pip install ziglang), python3 + pefile
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> bundling the game (single classic script, no ES modules)"
node tools/bundle.mjs

echo "==> building launcher"
cd native
python3 -m ziglang c++ -target x86_64-windows-gnu -O2 -std=c++17 \
  -I sdk/include -DUNICODE -D_UNICODE \
  launcher.cpp sdk/lib/libWebView2Loader.a \
  -o /tmp/DeadZone_base.exe -Wl,--subsystem,windows \
  -lole32 -loleaut32 -lshell32 -lws2_32 -lgdi32 -luser32 -ldwmapi -lshlwapi -lwininet
cd ..

echo "==> embedding icon + version info"
python3 tools/mkres.py
python3 tools/inject.py /tmp/DeadZone_base.exe /tmp/DeadZone.exe

echo "==> assembling release folder"
rm -rf dist && mkdir -p dist/DeadZone
cp /tmp/DeadZone.exe dist/DeadZone/DeadZone.exe
cp native/sdk/lib/WebView2Loader.dll dist/DeadZone/
cp -r app dist/DeadZone/app
# the pre-bundled file is what the page loads; the module sources stay for reference
cp README.md dist/DeadZone/ 2>/dev/null || true

echo "==> zipping"
(cd dist && zip -qr DeadZone-Windows-x64.zip DeadZone)
ls -lh dist/DeadZone-Windows-x64.zip
