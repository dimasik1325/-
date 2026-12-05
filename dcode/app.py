"""Dcode desktop interface. Tk stays on the main thread."""
from __future__ import annotations

import json
from pathlib import Path
from queue import Empty
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from .storage import MAX_CODE_BYTES, atomic_text
from .worker import Learner

BG = "#10141f"
PANEL = "#1a2030"
FG = "#e8edf7"
MUTED = "#9caac2"
ACCENT = "#78e1c3"
STARTER = '# Напишите свой код здесь. Через 3 секунды без ввода Dcode начнёт учиться.\n\ndef hello(name):\n    return f"Hello, {name}!"\n'


class DcodeApp:
    def __init__(self, root: tk.Tk, directory: Path, testing=False):
        self.root, self.directory = root, directory
        self.testing = testing
        self.closing = False
        self.failed = False
        self.generating = False
        self.learn_timer = None
        self.draft_timer = None
        self.last_submitted = None
        self.ready = False
        self.root.title("Dcode — локальная нейросеть для кода")
        self.root.geometry("1160x820")
        self.root.minsize(860, 650)
        self.root.configure(bg=BG)
        self.root.protocol("WM_DELETE_WINDOW", self.close)
        self.auto = tk.BooleanVar(value=True)
        self.paused = tk.BooleanVar(value=False)
        self.temperature = tk.DoubleVar(value=0.65)
        self.length = tk.IntVar(value=240)
        settings_path = directory / "settings.json"
        if settings_path.exists():
            try:
                settings = json.loads(settings_path.read_text(encoding="utf-8"))
                self.auto.set(bool(settings.get("auto_learn", True)))
            except (OSError, ValueError):
                pass
        self._styles()
        self._build()
        draft = directory / "draft.txt"
        try:
            text = draft.read_text(encoding="utf-8") if draft.exists() else STARTER
        except (OSError, UnicodeError) as exc:
            text = STARTER
            messagebox.showwarning("Черновик", f"Не удалось прочитать черновик: {exc}")
        self.editor.insert("1.0", text)
        self.editor.edit_modified(False)
        self.editor.bind("<<Modified>>", self.changed)
        self.root.bind("<Control-s>", lambda event: self.save_code())
        self.root.bind("<Control-Return>", lambda event: self.learn_now())
        self.worker = Learner(directory)
        self.worker.start()
        self.root.after(100, self.poll)
        self.log("Все вычисления локальные. Код не отправляется в интернет.")
        self.log("Данные обучения: " + str(directory))

    def _styles(self):
        style = ttk.Style(self.root)
        style.theme_use("clam")
        style.configure("TFrame", background=BG)
        style.configure("TLabel", background=BG, foreground=FG, font=("Segoe UI", 10))
        style.configure("TButton", background="#29364a", foreground=FG,
                        padding=(12, 8), borderwidth=0, font=("Segoe UI", 10))
        style.map("TButton", background=[("active", "#354964")], foreground=[("disabled", "#75839a")])
        style.configure("Accent.TButton", background=ACCENT, foreground="#10261f")
        style.map("Accent.TButton", background=[("active", "#a4f6de")])
        style.configure("TCheckbutton", background=BG, foreground=FG, font=("Segoe UI", 10))
        style.map("TCheckbutton", background=[("active", BG)])
        style.configure("TSpinbox", fieldbackground=PANEL, foreground=FG, arrowcolor=FG)
        style.configure("TEntry", fieldbackground=PANEL, foreground=FG)
        style.configure("TPanedwindow", background=BG)

    def label(self, parent, text, **kw):
        kw.setdefault("fg", FG)
        return tk.Label(parent, text=text, bg=BG, **kw)

    def _text(self, parent, **kwargs):
        frame = tk.Frame(parent, bg=PANEL)
        text = tk.Text(frame, bg=PANEL, fg=FG, insertbackground=ACCENT,
                       selectbackground="#35566b", font=("Consolas", 11),
                       relief="flat", padx=14, pady=12, wrap="none", **kwargs)
        ybar = ttk.Scrollbar(frame, orient="vertical", command=text.yview)
        xbar = ttk.Scrollbar(frame, orient="horizontal", command=text.xview)
        text.configure(yscrollcommand=ybar.set, xscrollcommand=xbar.set)
        ybar.pack(side="right", fill="y")
        xbar.pack(side="bottom", fill="x")
        text.pack(fill="both", expand=True)
        text.bind("<Control-a>", lambda e: (text.tag_add("sel", "1.0", "end"), "break")[-1])
        return frame, text

    def _build(self):
        body = tk.Frame(self.root, bg=BG, padx=24, pady=18)
        body.pack(fill="both", expand=True)
        header = tk.Frame(body, bg=BG)
        header.pack(fill="x")
        self.label(header, "Dcode", font=("Segoe UI", 30, "bold"), fg=ACCENT).pack(side="left")
        self.label(header, "  /  LOCAL LEARNING LAB", font=("Segoe UI", 10), fg=MUTED).pack(side="left", pady=(12, 0))
        self.label(header, "OFFLINE · CPU · WINDOWS", font=("Segoe UI", 9), fg=ACCENT).pack(side="right")
        self.label(body, "Маленькая нейросеть. Настоящее обучение. Ваши данные остаются у вас.",
                   anchor="w", font=("Segoe UI", 11), fg=MUTED).pack(fill="x", pady=(3, 12))
        self.metrics = tk.StringVar(value="Загрузка сохранённой модели…")
        tk.Label(body, textvariable=self.metrics, bg=PANEL, fg=ACCENT, padx=14, pady=12,
                 anchor="w", font=("Consolas", 11)).pack(fill="x")
        tools = tk.Frame(body, bg=BG)
        tools.pack(fill="x", pady=10)
        ttk.Button(tools, text="Открыть код", command=self.open_code).pack(side="left", padx=(0, 6))
        ttk.Button(tools, text="Сохранить код", command=self.save_code).pack(side="left", padx=(0, 6))
        self.learn_button = ttk.Button(tools, text="Учиться на этом коде", style="Accent.TButton", command=self.learn_now, state="disabled")
        self.learn_button.pack(side="left", padx=(0, 12))
        ttk.Checkbutton(tools, text="Автообучение", variable=self.auto, command=self.auto_changed).pack(side="left")
        self.pause_button = ttk.Checkbutton(tools, text="Пауза", variable=self.paused, command=self.pause_changed, state="disabled")
        self.pause_button.pack(side="right")
        panes = ttk.Panedwindow(body, orient="horizontal")
        panes.pack(fill="both", expand=True)
        left, right = tk.Frame(panes, bg=BG), tk.Frame(panes, bg=BG)
        panes.add(left, weight=3)
        panes.add(right, weight=2)
        self.label(left, "01  /  РЕДАКТОР И ОБУЧАЮЩИЙ ПРИМЕР", font=("Segoe UI", 9, "bold"), anchor="w").pack(fill="x", pady=(0, 8))
        frame, self.editor = self._text(left, undo=True)
        frame.pack(fill="both", expand=True, padx=(0, 10))
        self.label(right, "02  /  ПРОДОЛЖЕНИЕ КОДА", font=("Segoe UI", 9, "bold"), anchor="w").pack(fill="x", pady=(0, 8))
        self.label(right, "Начало кода (не текстовый запрос):", anchor="w", fg=MUTED).pack(fill="x")
        self.prompt = tk.Text(right, height=3, bg=PANEL, fg=FG, insertbackground=ACCENT,
                              relief="flat", font=("Consolas", 11), padx=10, pady=8)
        self.prompt.insert("1.0", "def ")
        self.prompt.pack(fill="x", pady=(5, 8))
        options = tk.Frame(right, bg=BG)
        options.pack(fill="x", pady=(0, 8))
        self.label(options, "Символов:", fg=MUTED).pack(side="left")
        ttk.Spinbox(options, from_=40, to=2000, increment=40, textvariable=self.length, width=5).pack(side="left", padx=6)
        self.label(options, "T:", fg=MUTED).pack(side="left")
        ttk.Spinbox(options, from_=0.1, to=2.0, increment=0.1, textvariable=self.temperature, width=5).pack(side="left", padx=6)
        self.generate_button = ttk.Button(right, text="Сгенерировать продолжение", command=self.generate, state="disabled")
        self.generate_button.pack(fill="x", pady=(0, 8))
        frame, self.output = self._text(right, height=6, state="disabled")
        frame.pack(fill="both", expand=True)
        ttk.Button(right, text="Добавить результат в редактор", command=self.insert_result).pack(fill="x", pady=(8, 0))
        self.label(body, "Экспериментальная модель ~103 тыс. параметров, не ChatGPT. Результаты могут быть бессмысленными. Код не запускается.",
                   fg=MUTED, anchor="w", font=("Segoe UI", 9), wraplength=1050).pack(fill="x", pady=(10, 3))
        self.label(body, "Автообучение сохраняет версии кода на диске. Не вводите пароли, токены и конфиденциальный код.",
                   fg="#edc682", anchor="w", font=("Segoe UI", 9), wraplength=1050).pack(fill="x", pady=(0, 7))
        bottom = tk.Frame(body, bg=BG)
        bottom.pack(fill="x")
        self.activity = tk.StringVar(value="Запуск…")
        tk.Label(bottom, textvariable=self.activity, bg=BG, fg=ACCENT, anchor="w").pack(side="left", fill="x", expand=True)
        self.backup_button = ttk.Button(bottom, text="Копия обучения", command=self.backup, state="disabled")
        self.backup_button.pack(side="right")
        self.logbox = tk.Text(body, height=3, bg=BG, fg=MUTED, font=("Consolas", 9),
                              relief="flat", state="disabled", wrap="word")
        self.logbox.pack(fill="x", pady=(7, 0))

    def log(self, text):
        from datetime import datetime
        self.logbox.configure(state="normal")
        self.logbox.insert("end", datetime.now().strftime("%H:%M:%S") + "  " + text + "\n")
        if int(self.logbox.index("end-1c").split(".")[0]) > 100:
            self.logbox.delete("1.0", "2.0")
        self.logbox.see("end")
        self.logbox.configure(state="disabled")

    def code(self):
        return self.editor.get("1.0", "end-1c")

    def changed(self, event=None):
        if not self.editor.edit_modified() or self.closing:
            return
        self.editor.edit_modified(False)
        if self.draft_timer:
            self.root.after_cancel(self.draft_timer)
        self.draft_timer = self.root.after(700, self.save_draft)
        if self.learn_timer:
            self.root.after_cancel(self.learn_timer)
        self.learn_timer = self.root.after(3000, self.auto_learn)

    def save_draft(self):
        self.draft_timer = None
        try:
            atomic_text(self.directory / "draft.txt", self.code())
        except OSError as exc:
            self.log("Не удалось сохранить черновик: " + str(exc))
            return False
        return True

    def submit(self, manual=False):
        text = self.code()
        if not text.strip() or (not manual and len(text.strip()) < 16):
            return
        if len(text.encode("utf-8")) > MAX_CODE_BYTES:
            if manual:
                messagebox.showwarning("Размер примера", "Максимальный размер примера — 256 КиБ.")
            else:
                self.log("Автообучение пропущено: код больше 256 КиБ.")
            return
        if manual or text != self.last_submitted:
            self.worker.commands.put(("learn", {"text": text, "repeat": manual}))
            self.last_submitted = text

    def auto_learn(self):
        self.learn_timer = None
        if self.auto.get() and not self.failed:
            self.submit()

    def learn_now(self):
        if self.ready and not self.failed and not self.closing:
            self.save_draft()
            self.submit(manual=True)

    def auto_changed(self):
        self.save_settings()
        if self.auto.get():
            self.auto_learn()

    def save_settings(self):
        try:
            atomic_text(self.directory / "settings.json", json.dumps({"auto_learn": self.auto.get()}))
        except OSError as exc:
            self.log("Не удалось сохранить настройки: " + str(exc))

    def pause_changed(self):
        if not self.failed:
            self.worker.commands.put(("pause", {"value": self.paused.get()}))

    def open_code(self):
        path = filedialog.askopenfilename(title="Открыть пример кода", filetypes=[("Исходный код", "*.py *.js *.ts *.java *.cpp *.c *.cs *.rs *.go *.sql *.txt"), ("Все файлы", "*.*")])
        if not path:
            return
        try:
            with open(path, "rb") as stream:
                raw = stream.read(MAX_CODE_BYTES + 1)
            if len(raw) > MAX_CODE_BYTES:
                raise ValueError("Максимальный размер файла — 256 КиБ.")
            text = raw.decode("utf-8-sig")
            self.editor.delete("1.0", "end")
            self.editor.insert("1.0", text)
            self.log("Открыт файл: " + Path(path).name)
        except (OSError, ValueError) as exc:
            messagebox.showerror("Не удалось открыть код", str(exc))

    def save_code(self):
        path = filedialog.asksaveasfilename(title="Сохранить код", defaultextension=".py", filetypes=[("Python", "*.py"), ("Все файлы", "*.*")])
        if path:
            try:
                atomic_text(Path(path), self.code())
                self.log("Код сохранён: " + Path(path).name)
            except OSError as exc:
                messagebox.showerror("Не удалось сохранить код", str(exc))
        return "break"

    def generate(self):
        if not self.ready or self.failed or self.closing or self.generating:
            return
        try:
            length, temperature = self.length.get(), self.temperature.get()
            if not 1 <= length <= 2000 or not 0.1 <= temperature <= 2.0:
                raise ValueError()
        except (ValueError, tk.TclError):
            messagebox.showwarning("Параметры", "Символов: 1–2000. Температура: 0.1–2.0.")
            return
        self.generating = True
        self.generate_button.configure(state="disabled")
        self.worker.commands.put(("generate", {"prompt": self.prompt.get("1.0", "end-1c")[-8192:],
                                               "length": length, "temperature": temperature}))

    def insert_result(self):
        result = self.output.get("1.0", "end-1c")
        if result:
            self.editor.insert("end", "\n" + result)
            self.editor.see("end")

    def backup(self):
        if not self.ready or self.failed or self.closing:
            return
        path = filedialog.asksaveasfilename(title="Резервная копия весов и примеров", initialfile="Dcode-backup.sqlite3", defaultextension=".sqlite3", filetypes=[("Dcode backup", "*.sqlite3")])
        if path:
            self.worker.commands.put(("backup", {"path": path}))

    def poll(self):
        try:
            while True:
                kind, event = self.worker.events.get_nowait()
                if kind == "ready":
                    self.ready = True
                    if not self.closing:
                        for widget in (self.learn_button, self.generate_button, self.pause_button, self.backup_button):
                            widget.configure(state="normal")
                elif kind == "stats":
                    loss = f'{event["loss"]:.3f}' if event["steps"] else "—"
                    self.metrics.set(f'ШАГОВ {event["steps"]:,}    |    LOSS {loss}    |    ПРИМЕРОВ {event["done"]}/{event["total"]}    |    ПАРАМЕТРОВ {event["parameters"]:,}')
                elif kind == "activity" and not self.closing:
                    self.activity.set(event["text"])
                elif kind == "log":
                    self.log(event["text"])
                elif kind == "generated":
                    self.output.configure(state="normal")
                    self.output.delete("1.0", "end")
                    self.output.insert("1.0", event["text"])
                    self.output.configure(state="disabled")
                    self.log("Продолжение сгенерировано. Проверьте его вручную; Dcode не выполняет код.")
                elif kind == "generation_done":
                    self.generating = False
                    if not self.closing and not self.failed:
                        self.generate_button.configure(state="normal")
                elif kind in ("error", "fatal"):
                    self.log(event["text"])
                    if kind == "fatal":
                        self.failed = True
                        self.activity.set("Обучение остановлено из-за ошибки; редактор доступен")
                        for widget in (self.learn_button, self.generate_button, self.pause_button, self.backup_button):
                            widget.configure(state="disabled")
                    if not self.closing and not self.testing:
                        messagebox.showerror("Dcode", event["text"])
        except Empty:
            pass
        if not self.closing:
            self.root.after(100, self.poll)

    def close(self):
        if self.closing:
            return
        if not self.save_draft():
            if not messagebox.askyesno("Черновик не сохранён", "Не удалось сохранить черновик. Всё равно выйти?"):
                return
        self.save_settings()
        if self.auto.get() and not self.failed:
            self.submit()
        self.closing = True
        for timer in (self.learn_timer, self.draft_timer):
            if timer:
                self.root.after_cancel(timer)
        for widget in (self.learn_button, self.generate_button, self.pause_button, self.backup_button):
            widget.configure(state="disabled")
        self.editor.configure(state="disabled")
        self.activity.set("Сохранение весов и очереди обучения… Не выключайте приложение.")
        self.worker.stop_requested.set()
        self.wait_for_shutdown()

    def wait_for_shutdown(self):
        if self.worker.is_alive():
            self.root.after(80, self.wait_for_shutdown)
        else:
            self.worker.join()
            self.root.destroy()
