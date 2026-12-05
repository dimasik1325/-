"""Isolated CPU instruction model and *real* persistent LoRA training.

Launched by the desktop client with an isolated embedded CPython runtime.
JSON lines on stdin/stdout; diagnostics only on stderr. No generated code execution.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from queue import Queue, Empty
import sys
from threading import Event, Thread
import traceback

for key, value in {"HF_HUB_DISABLE_TELEMETRY": "1", "HF_HUB_DISABLE_XET": "1",
                   "TOKENIZERS_PARALLELISM": "false", "DO_NOT_TRACK": "1",
                   "OMP_NUM_THREADS": "2", "MKL_NUM_THREADS": "2"}.items():
    os.environ[key] = value

# This script is copied beside chat_store.py into the isolated runtime.
try:
    from .chat_store import ChatStore
except ImportError:
    from chat_store import ChatStore

MODEL_ID = "Qwen/Qwen2.5-Coder-0.5B-Instruct"
SYSTEM = ("You are Dcode, a coding assistant. Follow the user's instructions. "
          "Provide complete, correct code when possible. Explain briefly in the user's language. "
          "Never claim to have executed or tested code. Do not reveal or invent secrets.")
MAX_INPUT_TOKENS = 768
TRAIN_TOKENS = 128


def emit(kind, **fields):
    print(json.dumps(dict(kind=kind, **fields), ensure_ascii=False), flush=True)


def load_base(directory, status):
    import torch
    from huggingface_hub import snapshot_download
    from transformers import AutoModelForCausalLM, AutoTokenizer
    os.environ["HF_HOME"] = str(directory / "hf-cache")
    torch.set_num_threads(2)
    model_path = directory / "instruction-model"
    marker = model_path / "dcode-download-complete.txt"
    if not marker.exists():
        status("Первое скачивание модели (~1 ГБ). Код и переписка не отправляются.")
        snapshot_download(MODEL_ID, local_dir=str(model_path),
                          allow_patterns=["*.json", "*.safetensors", "merges.txt", "vocab.json"],
                          max_workers=2)
        marker.write_text(MODEL_ID, encoding="utf-8")
    status("Загрузка Qwen2.5-Coder 0.5B в оперативную память…")
    tokenizer = AutoTokenizer.from_pretrained(str(model_path), local_files_only=True,
                                               trust_remote_code=False)
    base = AutoModelForCausalLM.from_pretrained(
        str(model_path), local_files_only=True, trust_remote_code=False,
        use_safetensors=True, torch_dtype=torch.float32, low_cpu_mem_usage=True,
        attn_implementation="eager")
    return tokenizer, base


class InstructionLearner:
    def __init__(self, base, tokenizer, store):
        import torch
        from peft import LoraConfig, get_peft_model
        self.torch, self.tokenizer, self.store = torch, tokenizer, store
        base.config.use_cache = False
        self.model = get_peft_model(base, LoraConfig(
            task_type="CAUSAL_LM", r=4, lora_alpha=8, lora_dropout=0.0,
            target_modules=["q_proj", "v_proj"], bias="none"))
        self.model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
        self.trainable = [p for p in self.model.parameters() if p.requires_grad]
        # SGD without momentum is stateless: no hidden optimizer history to lose on exit.
        self.optimizer = torch.optim.SGD(self.trainable, lr=0.02)
        self.steps, self.loss = 0, 0.0
        row = store.checkpoint()
        if row:
            from safetensors.torch import load
            from peft import set_peft_model_state_dict, get_peft_model_state_dict
            tensors = load(row[0])
            adapter = {k[8:]: v for k, v in tensors.items() if k.startswith("adapter.")}
            expected = get_peft_model_state_dict(self.model)
            if set(adapter) != set(expected) or any(adapter[k].shape != expected[k].shape for k in expected):
                raise ValueError("Несовместимый LoRA checkpoint; сохранённые веса НЕ сброшены.")
            if not all(torch.isfinite(t).all().item() for t in adapter.values()):
                raise ValueError("Повреждённые LoRA-веса; сохранённые веса НЕ сброшены.")
            set_peft_model_state_dict(self.model, adapter)
            if "rng" in tensors:
                torch.set_rng_state(tensors["rng"])
            self.steps, self.loss = row[1], row[2]
        else:
            self.save()
        self.model.eval()

    def save(self, turn_id=None, progress=None):
        from peft import get_peft_model_state_dict
        from safetensors.torch import save
        tensors = {"adapter." + k: v.detach().cpu().contiguous().clone()
                   for k, v in get_peft_model_state_dict(self.model).items()}
        tensors["rng"] = self.torch.get_rng_state()
        self.store.save(save(tensors), self.steps, self.loss, turn_id, progress)

    def messages(self, prompt, history):
        tok = self.tokenizer
        user = {"role": "user", "content": prompt}
        messages = [{"role": "system", "content": SYSTEM}]
        for _, question, answer in history[-3:]:
            messages.extend([{"role": "user", "content": question}, {"role": "assistant", "content": answer}])
        messages.append(user)
        while len(messages) > 2 and len(tok.apply_chat_template(messages, add_generation_prompt=True)) > MAX_INPUT_TOKENS:
            del messages[1:3]
        if len(tok.apply_chat_template(messages, add_generation_prompt=True)) > MAX_INPUT_TOKENS:
            raise ValueError("Задание слишком длинное для режима 8 ГБ. Сократите его примерно до 400–600 слов (русский — меньше).")
        return messages

    def generate(self, prompt, history, limit, stop, stream):
        from transformers import TextStreamer, StoppingCriteria, StoppingCriteriaList
        class Stop(StoppingCriteria):
            def __call__(self, input_ids, scores, **kwargs):
                return stop.is_set()
        class Stream(TextStreamer):
            def on_finalized_text(self, text, stream_end=False):
                if text:
                    stream(text)
        messages = self.messages(prompt, history)
        inputs = self.tokenizer.apply_chat_template(messages, add_generation_prompt=True,
                                                    return_tensors="pt", return_dict=True)
        self.model.eval()
        with self.torch.inference_mode():
            output = self.model.generate(
                **inputs, max_new_tokens=max(16, min(int(limit), 768)), do_sample=False,
                use_cache=True, pad_token_id=self.tokenizer.eos_token_id,
                stopping_criteria=StoppingCriteriaList([Stop()]),
                streamer=Stream(self.tokenizer, skip_prompt=True, skip_special_tokens=True))
        return self.tokenizer.decode(output[0, inputs["input_ids"].shape[1]:], skip_special_tokens=True)

    def train_pair(self, row, stop, max_tokens=TRAIN_TOKENS):
        """One genuine next-token gradient step on a bounded prompt/answer window."""
        if stop.is_set():
            return False
        torch, tok = self.torch, self.tokenizer
        turn_id, prompt, answer, progress = row
        prefix = tok.apply_chat_template([
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt}], add_generation_prompt=True)
        target = tok.encode(answer, add_special_tokens=False) + [tok.eos_token_id]
        # Cover different answer windows over time without exceeding the RAM budget.
        max_target = max_tokens // 2
        start = int(torch.randint(max(1, len(target) - max_target + 1), (1,)).item())
        context = (prefix + target[:start])[-max_tokens // 2:]
        chosen = target[start:start + max_target]
        ids = torch.tensor([context + chosen], dtype=torch.long)
        labels = ids.clone()
        labels[:, :len(context)] = -100
        self.model.train()
        self.optimizer.zero_grad(set_to_none=True)
        try:
            output = self.model(input_ids=ids, attention_mask=torch.ones_like(ids), labels=labels, use_cache=False)
            loss = output.loss
            if not torch.isfinite(loss):
                raise ValueError("Неконечная ошибка обучения. Обновление не выполнено.")
            loss.backward()
            torch.nn.utils.clip_grad_norm_(self.trainable, 1.0, error_if_nonfinite=True)
            if stop.is_set():
                self.optimizer.zero_grad(set_to_none=True)
                return False
            self.optimizer.step()
            self.steps += 1
            self.loss = float(loss.detach())
            self.save(turn_id, progress + 1)
            return True
        finally:
            self.optimizer.zero_grad(set_to_none=True)
            self.model.eval()


def run(directory):
    commands, cancel, shutdown = Queue(), Event(), Event()
    class StopSignal:
        def is_set(self):
            return cancel.is_set() or shutdown.is_set()
    stop_signal = StopSignal()
    def read_input():
        for line in sys.stdin:
            try:
                cmd = json.loads(line)
                if cmd.get("kind") == "cancel":
                    cancel.set()
                elif cmd.get("kind") == "exit":
                    cancel.set()
                    shutdown.set()
                else:
                    if cmd.get("kind") == "generate":
                        cancel.clear()
                    commands.put(cmd)
            except (ValueError, TypeError):
                continue
        cancel.set()
        shutdown.set()
    Thread(target=read_input, daemon=True).start()
    store = ChatStore(directory)
    try:
        tok, base = load_base(directory, lambda text: emit("status", text=text))
        if shutdown.is_set():
            return
        learner = InstructionLearner(base, tok, store)
        emit("ready", history=store.history(30), **store.stats())
        paused = False
        while not shutdown.is_set():
            try:
                cmd = commands.get(timeout=0.1)
            except Empty:
                row = None if paused else store.pending()
                if row:
                    cancel.clear()
                    emit("status", text="Настоящее LoRA-обучение на CPU… Можно остановить; сохранённые шаги не пропадут.")
                    try:
                        learner.train_pair(row, stop_signal)
                        emit("stats", **store.stats())
                    except Exception as exc:
                        paused = True  # Do not loop on an OOM or a bad sample.
                        emit("error", text="Обучение приостановлено: " + str(exc))
                    emit("idle", operation="train")
                continue
            kind = cmd.get("kind")
            try:
                if kind == "generate":
                    prompt = str(cmd.get("prompt", "")).strip()
                    if not prompt or len(prompt) > 12000:
                        raise ValueError("Введите задание до 12 000 символов.")
                    emit("status", text="Генерирую код на CPU…")
                    try:
                        answer = learner.generate(prompt, store.history(3), cmd.get("limit", 256), stop_signal,
                                                  lambda text: emit("token", text=text))
                        # Stop/partial answers are saved as history but never auto-trained.
                        turn_id = store.add(prompt, answer, learn=bool(cmd.get("learn")) and not stop_signal.is_set() and bool(answer.strip()))
                        emit("answer", id=turn_id, text=answer, cancelled=stop_signal.is_set())
                        emit("stats", **store.stats())
                    finally:
                        emit("idle", operation="generate")
                elif kind == "correct":
                    answer = str(cmd.get("answer", ""))
                    if len(answer.encode("utf-8")) > 128 * 1024:
                        raise ValueError("Исправление слишком большое (максимум 128 КиБ).")
                    store.correct(int(cmd["id"]), answer)
                    emit("stats", **store.stats())
                    emit("status", text="Исправление сохранено в очередь LoRA-обучения.")
                elif kind == "pause":
                    paused = bool(cmd.get("value"))
                    emit("status", text="Обучение на паузе" if paused else "Обучение возобновлено")
                elif kind == "backup":
                    store.backup(cmd["path"])
                    emit("status", text="Резервная копия чата и LoRA сохранена.")
            except Exception as exc:
                emit("error", text=str(exc))
                emit("idle", operation=kind)
    finally:
        # Accepted corrections must survive a close before the next training step.
        while True:
            try:
                remaining = commands.get_nowait()
            except Empty:
                break
            try:
                if remaining.get("kind") == "correct":
                    text = str(remaining.get("answer", ""))
                    if len(text.encode("utf-8")) <= 128 * 1024:
                        store.correct(int(remaining["id"]), text)
                elif remaining.get("kind") == "backup":
                    store.backup(remaining["path"])
            except Exception:
                traceback.print_exc(file=sys.stderr)
        store.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", required=True, type=Path)
    args = parser.parse_args()
    args.data_dir.mkdir(parents=True, exist_ok=True)
    try:
        run(args.data_dir)
        return 0
    except Exception:
        traceback.print_exc(file=sys.stderr)
        emit("fatal", text="Не удалось загрузить модель/адаптер. Проверьте интернет при первом запуске, свободную память и engine.log. Сохранения НЕ сброшены.")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
