"""Install an isolated, pinned CPU engine after explicit user consent.

The GUI executable does not require a system Python installation. Dependency/model
requests contain no chat data. All subprocesses use argv, never shell=True.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from threading import Event
import urllib.request
import zipfile

PYTHON_URL = "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip"
PIP_VERSION = "25.0.1"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def payload_path(name):
    if getattr(sys, "frozen", False):
        return Path(sys._MEIPASS) / "engine" / name
    if name == "engine-requirements.txt":
        return Path(__file__).resolve().parent.parent / name
    return Path(__file__).resolve().parent / name


def safe_extract(archive, destination):
    destination = Path(destination).resolve()
    with zipfile.ZipFile(archive) as zf:
        if sum(item.file_size for item in zf.infolist()) > 256 * 1024 * 1024:
            raise ValueError("Слишком большой архив среды Python.")
        for item in zf.infolist():
            target = (destination / item.filename).resolve()
            if (not target.is_relative_to(destination) or ":" in item.filename
                    or "\\" in item.filename or ".." in item.filename.split("/")):
                raise ValueError("Небезопасный путь в архиве.")
        zf.extractall(destination)


def download(url, destination, cancel, sha256=None):
    temp = destination.with_suffix(destination.suffix + ".part")
    digest = hashlib.sha256()
    try:
        with urllib.request.urlopen(url, timeout=40) as response, temp.open("wb") as out:
            total = 0
            while True:
                if cancel.is_set():
                    raise InterruptedError("Установка отменена.")
                chunk = response.read(128 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > 64 * 1024 * 1024:
                    raise ValueError("Неожиданный размер загрузки.")
                digest.update(chunk)
                out.write(chunk)
        if sha256 and digest.hexdigest() != sha256:
            raise ValueError("Контрольная сумма загруженного файла не совпала.")
        os.replace(temp, destination)
    finally:
        if temp.exists():
            temp.unlink()


def prepare_runtime(directory, status, cancel, process_changed=lambda p: None):
    """Source runs may opt into the current environment; frozen Windows uses embed."""
    requirements = payload_path("engine-requirements.txt").read_bytes()
    version = hashlib.sha256(requirements + b"python-3.12.10-runtime-v1").hexdigest()[:12]
    runtime = directory / ("engine-runtime-" + version)
    runtime.mkdir(parents=True, exist_ok=True)
    if os.name != "nt":
        # Developer mode only: install requirements manually. Never modify system Python.
        executable = Path(sys.executable)
        return executable, install_payload(runtime)
    executable = runtime / "python.exe"
    marker = runtime / "dcode-ready.txt"
    if not executable.exists():
        status("Скачивание изолированного Python с python.org (~11 МБ)…")
        archive = runtime / "python.zip"
        download(PYTHON_URL, archive, cancel)
        safe_extract(archive, runtime)
        archive.unlink()
    packages = runtime / "Lib" / "site-packages"
    packages.mkdir(parents=True, exist_ok=True)
    # Explicit paths: no inherited site-packages/PYTHONPATH or user site imports.
    (runtime / "python312._pth").write_text("python312.zip\n.\nLib/site-packages\npayload\nimport site\n", encoding="utf-8")
    if not marker.exists():
        status("Установка pip (проверяется SHA-256 PyPI)…")
        with urllib.request.urlopen(f"https://pypi.org/pypi/pip/{PIP_VERSION}/json", timeout=40) as response:
            metadata = json.load(response)
        wheel = next(item for item in metadata["urls"] if item["filename"].endswith(".whl"))
        # Do not follow an arbitrary package metadata URL to a different host.
        if not wheel["url"].startswith("https://files.pythonhosted.org/"):
            raise ValueError("Неожиданный сервер wheel-файла pip.")
        wheel_path = runtime / "pip.whl"
        download(wheel["url"], wheel_path, cancel, wheel["digests"]["sha256"])
        safe_extract(wheel_path, packages)
        wheel_path.unlink()
        req = runtime / "engine-requirements.txt"
        req.write_bytes(requirements)
        status("Установка PyTorch CPU и Transformers. Нужен интернет; первая установка может занять 5–20 минут…")
        env = os.environ.copy()
        env.update(PIP_DISABLE_PIP_VERSION_CHECK="1", PYTHONNOUSERSITE="1", PYTHONUTF8="1")
        command = [str(executable), "-m", "pip", "install", "--no-warn-script-location",
                   "--no-cache-dir", "--index-url", "https://pypi.org/simple",
                   "--target", str(packages), "--upgrade", "-r", str(req)]
        with (directory / "install.log").open("w", encoding="utf-8") as log:
            proc = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT,
                                    env=env, creationflags=NO_WINDOW)
            process_changed(proc)
            while proc.poll() is None:
                if cancel.wait(0.25):
                    proc.terminate()
                    proc.wait(timeout=20)
                    raise InterruptedError("Установка отменена; можно повторить запуск.")
            process_changed(None)
            if proc.returncode:
                raise RuntimeError("Не удалось установить библиотеки. Подробности: " + str(directory / "install.log"))
        test = subprocess.run([str(executable), "-c", "import torch, transformers, peft, safetensors"],
                              capture_output=True, creationflags=NO_WINDOW, timeout=90, env=env)
        if test.returncode:
            with (directory / "install.log").open("a", encoding="utf-8") as log:
                log.write(test.stderr.decode("utf-8", errors="replace"))
            raise RuntimeError("Библиотеки не запустились. Проверьте install.log; может требоваться Microsoft Visual C++ Redistributable x64.")
        marker.write_text(version, encoding="ascii")
    return executable, install_payload(runtime)


def install_payload(runtime):
    target = runtime / "payload"
    target.mkdir(parents=True, exist_ok=True)
    for name in ("llm_engine.py", "llm_selftest.py", "chat_store.py"):
        shutil.copyfile(payload_path(name), target / name)
    return target / "llm_engine.py"
