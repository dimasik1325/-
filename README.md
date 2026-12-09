# DEAD ZONE — 3D шутер против зомби от первого лица

Полноценный FPS на Three.js/WebGL с моделями зомби со Sketchfab, скелетной анимацией,
оружием с отдачей, волнами врагов и нативным Windows-лаунчером.

## Скачать готовую игру

* **Windows (x64)**: `game/dist/DeadZone-Windows-x64.zip` — распаковать, запустить
  `DeadZone.exe`. Ничего больше ставить не нужно (кроме системного WebView2, который
  уже есть на Windows 11 и почти на всех Windows 10).
* **Онлайн/браузер**: `cd game/app && python3 -m http.server 8080` → `http://localhost:8080`.

Подробности, управление, устройство проекта и лицензии ассетов — в
[`game/README.md`](game/README.md).

## Структура

```
game/
  app/                 игра (HTML/CSS/JS + GLB-модели + three.js)
  native/              исходники лаунчера C++ (Win32 + WebView2), SDK, иконки
  tools/               сборка релиза и headless-тесты
  dist/                собранный релиз
```
