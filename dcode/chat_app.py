"""Prompt → code chat UI, backed by a pretrained LLM and persistent LoRA."""
from __future__ import annotations

import json
from pathlib import Path
from queue import Empty
import time
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from .app import DcodeApp, BG, FG, PANEL, ACCENT, MUTED
from .chat_client import ChatClient
from .storage import atomic_text


class ChatApp(DcodeApp):
    """Reuse only the laboratory UI's theme and text-widget helpers."""
    def __init__(self, root, directory, testing=False, client_factory=ChatClient):
        self.root, self.directory, self.testing = root, Path(directory), testing
        self.client_factory = client_factory
        self.client = None
        self.ready = self.busy = self.closing = False
        self.last_id = None
        self.history_text = ""
        self.draft_timer = None
        self.close_started = None
        self.auto = tk.BooleanVar(value=True)
        self.pause = tk.BooleanVar(value=False)
        self.limit = tk.IntVar(value=256)
        self.status = tk.StringVar(value="Нажмите «Запустить модель». Для первого запуска нужен интернет.")
        self.metrics = tk.StringVar(value="Qwen2.5-Coder 0.5B · CPU · LoRA rank 4 · память чата ≠ обучение")
        self.settings = {}
        try:
            self.settings = json.loads((self.directory / "chat-settings.json").read_text(encoding="utf-8"))
            self.auto.set(bool(self.settings.get("auto", True)))
        except (OSError, ValueError):
            pass
        self.root.title("Dcode 2 — чат-программист с локальным LoRA-обучением")
        self.root.geometry("1180x850")
        self.root.minsize(1000, 740)
        self.root.configure(bg=BG)
        self.root.protocol("WM_DELETE_WINDOW", self.close)
        self._styles()
        self._build_chat()
        try:
            self.prompt.insert("1.0", (self.directory / "chat-draft.txt").read_text(encoding="utf-8"))
        except OSError:
            pass
        self.prompt.edit_modified(False)
        self.prompt.bind("<<Modified>>", self.prompt_changed)
        self.prompt.bind("<Control-Return>", self.send_prompt)
        self.root.after(100, self.poll)
        if self.settings.get("consent") and not testing:
            self.root.after(200, lambda: self.start_model(ask=False))

    def _build_chat(self):
        body = tk.Frame(self.root, bg=BG, padx=22, pady=16)
        body.pack(fill="both", expand=True)
        header = tk.Frame(body, bg=BG)
        header.pack(fill="x")
        self.label(header, "Dcode 2", font=("Segoe UI", 28, "bold"), fg=ACCENT).pack(side="left")
        self.label(header, "  /  CHAT + REAL LoRA", fg=MUTED, font=("Segoe UI", 10)).pack(side="left", pady=(10, 0))
        self.start_button = ttk.Button(header, text="Запустить модель", command=self.start_model)
        self.start_button.pack(side="right")
        self.label(body, "Напиши, что сделать → получи код → исправь ответ → обучи адаптер. Всё на твоём ПК.",
                   anchor="w", fg=MUTED, font=("Segoe UI", 11)).pack(fill="x", pady=(6, 10))
        tk.Label(body, textvariable=self.metrics, bg=PANEL, fg=ACCENT, anchor="w",
                 padx=12, pady=10, font=("Segoe UI", 10)).pack(fill="x")
        tools = tk.Frame(body, bg=BG)
        tools.pack(fill="x", pady=9)
        ttk.Checkbutton(tools, text="Обучать на каждом ответе", variable=self.auto,
                        command=self.save_settings).pack(side="left")
        ttk.Checkbutton(tools, text="Пауза обучения", variable=self.pause,
                        command=self.pause_changed).pack(side="left", padx=14)
        self.label(tools, "Лимит новых токенов:", fg=MUTED).pack(side="left")
        ttk.Spinbox(tools, from_=32, to=768, increment=32, width=5, textvariable=self.limit).pack(side="left", padx=7)
        ttk.Button(tools, text="Копия обучения", command=self.backup).pack(side="right")
        self.label(body, "Автообучение меняет LoRA-веса, но может закреплять ошибки. Надёжнее обучать на проверенных исправлениях.",
                   anchor="w", fg="#edc682", font=("Segoe UI", 9), wraplength=1080).pack(fill="x", pady=(0, 8))
        panes = ttk.Panedwindow(body, orient="horizontal")
        panes.pack(fill="both", expand=True)
        left, right = tk.Frame(panes, bg=BG), tk.Frame(panes, bg=BG)
        panes.add(left, weight=3)
        panes.add(right, weight=2)
        self.label(left, "01 / ДИАЛОГ", anchor="w", font=("Segoe UI", 9, "bold")).pack(fill="x", pady=(0, 7))
        frame, self.transcript = self._text(left, height=10, state="disabled")
        self.transcript.configure(wrap="word")
        frame.pack(fill="both", expand=True, padx=(0, 10))
        self.label(right, "02 / ПРОВЕРЬ И ИСПРАВЬ ОТВЕТ", anchor="w", font=("Segoe UI", 9, "bold")).pack(fill="x", pady=(0, 7))
        frame, self.correction = self._text(right, height=10, undo=True)
        frame.pack(fill="both", expand=True)
        self.train_button = ttk.Button(right, text="Учиться на исправленном ответе", command=self.train_correction,
                                       style="Accent.TButton", state="disabled")
        self.train_button.pack(fill="x", pady=(8, 5))
        row = tk.Frame(right, bg=BG)
        row.pack(fill="x")
        ttk.Button(row, text="Копировать", command=self.copy_answer).pack(side="left", expand=True, fill="x", padx=(0, 5))
        ttk.Button(row, text="Сохранить .txt", command=self.save_answer).pack(side="left", expand=True, fill="x")
        self.label(body, "ЗАДАНИЕ  /  например: «Напиши калькулятор на Python с кнопками и окном»", anchor="w", fg=MUTED,
                   font=("Segoe UI", 10)).pack(fill="x", pady=(12, 5))
        input_row = tk.Frame(body, bg=BG)
        input_row.pack(fill="x")
        frame, self.prompt = self._text(input_row, height=4, undo=True)
        self.prompt.configure(wrap="word")
        frame.pack(side="left", fill="both", expand=True)
        buttons = tk.Frame(input_row, bg=BG, padx=10)
        buttons.pack(side="right", fill="y")
        self.send_button = ttk.Button(buttons, text="Отправить\nCtrl+Enter", command=self.send_prompt,
                                      style="Accent.TButton", state="disabled")
        self.send_button.pack(fill="x", pady=(0, 6))
        self.stop_button = ttk.Button(buttons, text="Стоп", command=self.cancel_current, state="disabled")
        self.stop_button.pack(fill="x")
        tk.Label(body, textvariable=self.status, bg=BG, fg=ACCENT, anchor="w", justify="left",
                 wraplength=1080, font=("Segoe UI", 10)).pack(fill="x", pady=(10, 4))
        self.label(body, "Маленькая модель ≠ качество ChatGPT. На 8 ГБ CPU генерация и обучение медленные. Код автоматически не запускается.",
                   fg=MUTED, font=("Segoe UI", 9), anchor="w", wraplength=1080).pack(fill="x")
        self.label(body, "Чат, исправления и LoRA хранятся локально без шифрования. Не вводи пароли и токены.",
                   fg=MUTED, font=("Segoe UI", 9), anchor="w").pack(fill="x")

    def save_settings(self):
        self.settings["auto"] = self.auto.get()
        try:
            atomic_text(self.directory / "chat-settings.json", json.dumps(self.settings))
        except OSError as exc:
            self.status.set("Не удалось сохранить настройки: " + str(exc))

    def start_model(self, ask=True):
        if self.closing or (self.client and self.client.is_alive()):
            return
        if ask and not self.testing:
            consent = messagebox.askyesno("Первый запуск локальной модели", "Dcode установит отдельный Python, PyTorch и модель Qwen2.5-Coder 0.5B.\n\n"
                "Нужны интернет, примерно 1–3 ГБ загрузок и не менее 6 ГБ свободного места. Первая установка может занять 5–20 минут. "
                "На 8 ГБ ОЗУ закройте тяжёлые программы.\n\nИсточники: python.org, PyPI, Hugging Face. Переписка им не отправляется. "
                "Далее генерация и LoRA-обучение работают локально.\n\nПродолжить?")
            if not consent:
                return
        self.settings["consent"] = True
        self.save_settings()
        self.ready = False
        self.start_button.configure(state="disabled")
        self.stop_button.configure(state="normal")
        self.status.set("Подготовка локального движка…")
        self.client = self.client_factory(self.directory)
        self.client.start()

    def append(self, text):
        self.transcript.configure(state="normal")
        self.transcript.insert("end", text)
        self.transcript.see("end")
        self.transcript.configure(state="disabled")

    def send_prompt(self, event=None):
        if not self.ready or self.busy or self.closing:
            return "break"
        prompt = self.prompt.get("1.0", "end-1c").strip()
        if not prompt:
            return "break"
        try:
            limit = self.limit.get()
            if not 16 <= limit <= 768 or len(prompt) > 12000:
                raise ValueError()
        except (ValueError, tk.TclError):
            self.show_error("Лимит: 16–768 токенов. Задание: не более 12 000 символов.")
            return "break"
        if self.client.send("generate", prompt=prompt, limit=limit, learn=self.auto.get()):
            self.append("\nТЫ\n" + prompt + "\n\nDcode\n")
            self.correction.delete("1.0", "end")
            self.last_id = None
            self.train_button.configure(state="disabled")
            self.busy = True
            self.send_button.configure(state="disabled")
            self.stop_button.configure(state="normal")
            self.status.set("Запрос в очереди. Если идёт обучение, дождитесь окончания текущего шага…")
            self.prompt.delete("1.0", "end")
            self.save_draft()
        return "break"

    def cancel_current(self):
        if self.client:
            if self.ready:
                self.client.send("cancel")
                # Pause pending training too, otherwise the same pending pair would restart.
                self.pause.set(True)
                self.client.send("pause", value=True)
                self.status.set("Остановка после текущего токена / прохода обучения… Обучение на паузе.")
            else:
                self.client.stop()
                self.client.force_stop()
                self.status.set("Остановка загрузки/установки…")

    def pause_changed(self):
        if self.client and self.ready:
            self.client.send("pause", value=self.pause.get())

    def train_correction(self):
        if self.ready and not self.closing and self.last_id is not None:
            answer = self.correction.get("1.0", "end-1c")
            if answer.strip():
                self.client.send("correct", id=self.last_id, answer=answer)
                self.status.set("Исправление отправлено в очередь настоящего LoRA-обучения.")

    def copy_answer(self):
        text = self.correction.get("1.0", "end-1c")
        if text:
            self.root.clipboard_clear()
            self.root.clipboard_append(text)

    def save_answer(self):
        path = filedialog.asksaveasfilename(title="Сохранить ответ (может содержать Markdown)", defaultextension=".txt")
        if path:
            try:
                atomic_text(Path(path), self.correction.get("1.0", "end-1c"))
            except OSError as exc:
                self.show_error(str(exc))

    def backup(self):
        if not self.ready or self.closing:
            return
        path = filedialog.asksaveasfilename(title="Копия чата и LoRA", initialfile="Dcode-chat-backup.sqlite3", defaultextension=".sqlite3")
        if path:
            self.client.send("backup", path=path)

    def prompt_changed(self, event=None):
        if not self.prompt.edit_modified() or self.closing:
            return
        self.prompt.edit_modified(False)
        if self.draft_timer:
            self.root.after_cancel(self.draft_timer)
        self.draft_timer = self.root.after(700, self.save_draft)

    def save_draft(self):
        if self.draft_timer:
            self.root.after_cancel(self.draft_timer)
        self.draft_timer = None
        try:
            atomic_text(self.directory / "chat-draft.txt", self.prompt.get("1.0", "end-1c"))
            return True
        except OSError as exc:
            self.status.set("Не удалось сохранить черновик: " + str(exc))
            return False

    def show_error(self, text):
        self.status.set(text)
        if not self.testing and not self.closing:
            messagebox.showerror("Dcode", text)

    def update_stats(self, event):
        loss = "—" if event.get("loss") is None else f'{event["loss"]:.3f}'
        self.metrics.set(f'Qwen2.5-Coder 0.5B · ШАГОВ LoRA: {event["steps"]} · LOSS: {loss} · ОТВЕТОВ: {event["turns"]} · В ОЧЕРЕДИ: {event["pending"]}')

    def poll(self):
        if self.client:
            try:
                while True:
                    event = self.client.events.get_nowait()
                    kind = event.get("kind")
                    if kind == "ready":
                        self.ready = True
                        self.busy = False
                        self.transcript.configure(state="normal")
                        self.transcript.delete("1.0", "end")
                        self.transcript.configure(state="disabled")
                        for turn_id, prompt, answer in event.get("history", []):
                            self.append("\nТЫ\n" + prompt + "\n\nDcode\n" + answer + "\n")
                            self.last_id = turn_id
                            self.correction.delete("1.0", "end")
                            self.correction.insert("1.0", answer)
                        self.update_stats(event)
                        if not self.closing:
                            self.send_button.configure(state="normal")
                            if self.last_id is not None:
                                self.train_button.configure(state="normal")
                            self.status.set("Модель готова. Напиши задание обычным языком.")
                        self.client.send("pause", value=self.pause.get())
                    elif kind == "token":
                        self.append(event["text"])
                    elif kind == "answer":
                        self.append("\n")
                        self.last_id = event["id"]
                        self.correction.delete("1.0", "end")
                        self.correction.insert("1.0", event["text"])
                        self.busy = False
                        if not self.closing:
                            self.train_button.configure(state="normal")
                    elif kind == "stats":
                        self.update_stats(event)
                    elif kind == "status" and not self.closing:
                        self.status.set(event["text"])
                    elif kind == "idle" and not self.closing:
                        if event.get("operation", "generate") == "generate":
                            self.busy = False
                        self.send_button.configure(state="normal" if self.ready and not self.busy else "disabled")
                        if not self.busy:
                            self.status.set("Готово. Шаги LoRA сохранены. Можно отправить новое задание.")
                    elif kind in ("error", "fatal"):
                        self.busy = False
                        self.show_error(event["text"])
                        if kind == "fatal":
                            self.ready = False
                    elif kind == "stopped":
                        self.ready = self.busy = False
                        self.send_button.configure(state="disabled")
                        self.train_button.configure(state="disabled")
                        self.stop_button.configure(state="disabled")
                        if not self.closing:
                            self.start_button.configure(state="normal", text="Запустить снова")
            except Empty:
                pass
        if not self.closing:
            self.root.after(100, self.poll)

    def close(self):
        if self.closing:
            return
        if not self.save_draft() and not self.testing:
            if not messagebox.askyesno("Черновик не сохранён", "Всё равно выйти?"):
                return
        self.save_settings()
        self.closing = True
        self.close_started = time.monotonic()
        self.prompt.configure(state="disabled")
        self.send_button.configure(state="disabled")
        self.train_button.configure(state="disabled")
        self.stop_button.configure(state="disabled")
        self.status.set("Завершение текущей операции. Сохранённые LoRA-шаги и чат останутся на диске…")
        if self.client:
            self.client.stop()
        self.wait_for_shutdown()

    def wait_for_shutdown(self):
        if self.client and self.client.is_alive():
            if time.monotonic() - self.close_started > 25:
                if self.testing or messagebox.askyesno("Движок ещё завершает работу", "Принудительно закрыть? Незавершённый шаг обучения будет потерян; предыдущая транзакция сохранена."):
                    self.client.force_stop()
                self.close_started = time.monotonic()
            self.root.after(100, self.wait_for_shutdown)
        else:
            if self.client:
                self.client.join()
            self.root.destroy()
