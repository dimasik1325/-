# Build tools

* `package.sh` — builds `DeadZone.exe` (zig + MinGW target), embeds the icon and
  version resource, copies `app/` and `WebView2Loader.dll`, and zips the release.
* `mkres.py` — creates `appres.res` (icons 16…256 px + VERSIONINFO).
* `inject.py` — injects the `.rsrc` section into the PE produced by zig.
* `*shot*.mjs`, `sim.mjs` — headless Chromium harnesses used to screenshot and
  simulate the game while developing (puppeteer-core + @sparticuz/chromium).

One-time setup:
```
python3 -m pip install --user --break-system-packages ziglang pefile
npm i puppeteer-core @sparticuz/chromium
```
