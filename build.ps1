$ErrorActionPreference = "Stop"
python -m pip install -r requirements-build.txt
if ($LASTEXITCODE -ne 0) { throw "Dependencies failed" }
python -m unittest discover -s tests -v
if ($LASTEXITCODE -ne 0) { throw "Tests failed" }
python -m PyInstaller --noconfirm --clean --onefile --windowed --name Dcode --add-data "dcode/llm_engine.py;engine" --add-data "dcode/llm_selftest.py;engine" --add-data "dcode/chat_store.py;engine" --add-data "engine-requirements.txt;engine" --exclude-module torch --exclude-module transformers --exclude-module peft launcher.py
if ($LASTEXITCODE -ne 0) { throw "Build failed" }
python tools/check_windows.py dist/Dcode.exe
if ($LASTEXITCODE -ne 0) { throw "Executable smoke tests failed" }
Write-Host "Ready: dist/Dcode.exe"
