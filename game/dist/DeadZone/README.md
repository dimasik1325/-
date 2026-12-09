# DEAD ZONE — 3D шутер против зомби от первого лица

Полноценный **3D-шутер от первого лица** на движке WebGL (Three.js) с реалистичными
моделями зомби с **Sketchfab**, скелетной анимацией, оружием с отдачей и волнами врагов.

## Как играть

**Windows:** запустить `DeadZone.exe` (Windows 10/11, 64-bit).
Ничего устанавливать не нужно, кроме системного компонента *Microsoft Edge WebView2*
— он уже есть на Windows 11 и почти на всех Windows 10.

Если при запуске что-то пошло не так, игра больше не закрывается молча:

* прогресс запуска пишется в `%LOCALAPPDATA%\DeadZone\launcher.log`;
* ошибки из самой игры (JS, отсутствие WebGL, зависшая загрузка) показываются
  прямо в окне игры, а также попадают в тот же лог;
* если WebView2 не может стартовать или движок падает — лаунчер предлагает
  два пути: поставить WebView2 Runtime или **открыть игру в обычном браузере**
  (`DeadZone.exe --browser` — принудительно этот режим; окно лаунчера остаётся
  работать как локальный сервер, пока вы играете).

**Онлайн (браузер):** можно открыть `app/index.html` через любой локальный веб-сервер:
```
cd app && python -m http.server 8080   →   http://localhost:8080
```
(через file:// не работает из-за ES-модулей и CORS).

## Управление

| Клавиша | Действие |
|---|---|
| WASD | движение |
| Мышь | обзор / прицел |
| ЛКМ | огонь |
| ПКМ | прицеливание (ADS) |
| R | перезарядка |
| Shift | бег |
| Пробел | прыжок |
| 1 / 2 / 3, колесо | Bullpup AR / Heavy LMG / Marksman DMR |
| F | фонарь (тактический) |
| F11 | полный экран |
| Esc | пауза |

## Что внутри

* **Локация**: ночной заброшенный квартал 124×124 м — склад, дом, заправка, контейнеры,
  укрытия, мигающие фонари, горящая бочка, туман, лунный свет с тенями.
* **Зомби (реалистичные, с анимациями)**:
  * *Ходок* — Zombie Hazmat (LxNazarov, Sketchfab, CC BY 4.0): idle / walk / attack;
  * *Бегун* — Thin Zombie (Rosswet Mobile, CC BY 3.0): run, 3 атаки, попадания, 3 смерти;
  * *Громила* — Zombie Rigged & Animated (Aiden Studios, Sketchfab, CC BY 4.0): idle / walk / attack, 340 HP.
  У каждого — ходьба по анимации, атака с анимацией и уроном, flinch при попадании,
  анимация смерти, хедшоты (×2.9 урона), отдельная коллизия.
* **Оружие (Sketchfab, CC BY 4.0)**: Bullpup AR, Heavy LMG, Marksman DMR —
  своя скорострельность, магазин, отдача, разброс, прицеливание, перезарядка.
* **Волны**: бесконечные, растёт сложность (число, скорость, HP, урон), между волнами —
  припасы, аптечки, бонусы к очкам.
* **Звук**: полностью процедурный WebAudio — выстрелы, попадания, рычание зомби,
  перезарядка, шаги, ветер, сердцебиение.
* **HUD**: HP, боезапас, мини-карта с врагами, счётчик волн/убийств, хитмаркер,
  кровавые эффекты, killfeed.

## Структура

```
DeadZone.exe          нативный лаунчер (C++/Win32 + WebView2)
app/                  сама игра (HTML/CSS/JS + GLB-модели)
  index.html, style.css
  js/main.js          игровой цикл, волны, HUD, спавн
  js/level.js         генерация уровня и процедурных текстур
  js/player.js        игрок, оружие, отдача, viewmodel
  js/zombies.js       ИИ зомби, анимации, попадания
  js/effects.js       кровь, трассеры, вспышки, декали
  js/audio.js         процедурный звук
  assets/models/      GLB-модели зомби и оружия
  vendor/three/       Three.js r170
native/               исходники лаунчера (C++), SDK WebView2
WebView2Loader.dll    загрузчик WebView2 (нужен рядом с exe)
```

## Лицензии ассетов

| Файл | Модель | Автор | Лицензия |
|---|---|---|---|
| zombie_hazmat.glb | Zombie Hazmat | LxNazarov | CC BY 4.0 (Sketchfab) |
| zombie_brute.glb | Zombie (Rigged & Animated) | Aiden Studios | CC BY 4.0 (Sketchfab) |
| zombie_thin.glb | Thin Zombie (Awake Zombie) | Rosswet Mobile | CC BY 3.0 (OpenGameArt) |
| gun_bullpup.glb | Bullpup Assault Rifle | hunter26 | CC BY 4.0 (Sketchfab) |
| gun_lmg.glb | Heavy Assault Rifle | pixelgrapher | CC BY 4.0 (Sketchfab) |
| gun_marksman.glb | Sci-Fi Gun (Low Poly) | Pieter Ferreira | CC BY 4.0 (Sketchfab) |

Three.js — MIT. Код игры и лаунчер — MIT.
