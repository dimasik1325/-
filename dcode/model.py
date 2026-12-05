"""A small byte-level neural language model with real online Adam updates.

No network, pickle, shell execution, or third-party model download is used.
This is an educational model, not a pretrained coding assistant.
"""
from __future__ import annotations

import io
import json
import numpy as np


class CodeModel:
    CONTEXT = 32
    EMBED = 16
    HIDDEN = 128
    VERSION = 1

    def __init__(self, seed: int = 42):
        self.rng = np.random.default_rng(seed)
        self.params = {
            "embedding": (self.rng.normal(0, 0.12, (256, self.EMBED))).astype(np.float32),
            "w1": (self.rng.normal(0, 0.045, (self.CONTEXT * self.EMBED, self.HIDDEN))).astype(np.float32),
            "b1": np.zeros(self.HIDDEN, dtype=np.float32),
            "w2": (self.rng.normal(0, 0.06, (self.HIDDEN, 256))).astype(np.float32),
            "b2": np.zeros(256, dtype=np.float32),
        }
        self.m = {k: np.zeros_like(v) for k, v in self.params.items()}
        self.v = {k: np.zeros_like(v) for k, v in self.params.items()}
        self.steps = 0
        self.loss = 0.0

    @property
    def parameter_count(self):
        return sum(p.size for p in self.params.values())

    def train_step(self, text: str, batch_size: int = 32) -> float:
        data = np.frombuffer(bytes(self.CONTEXT) + text.encode("utf-8"), dtype=np.uint8)
        if len(data) <= self.CONTEXT:
            raise ValueError("Empty training text")
        positions = self.rng.integers(self.CONTEXT, len(data), size=batch_size)
        indices = positions[:, None] - np.arange(self.CONTEXT, 0, -1)
        x, y = data[indices], data[positions].astype(np.int64)
        p = self.params
        embedded = p["embedding"][x].reshape(batch_size, -1)
        hidden = np.tanh(embedded @ p["w1"] + p["b1"])
        logits = hidden @ p["w2"] + p["b2"]
        logits -= logits.max(axis=1, keepdims=True)
        probs = np.exp(logits)
        probs /= probs.sum(axis=1, keepdims=True)
        loss = float(-np.log(probs[np.arange(batch_size), y] + 1e-12).mean())
        dz = probs.copy()
        dz[np.arange(batch_size), y] -= 1
        dz /= batch_size
        dh = (dz @ p["w2"].T) * (1 - hidden * hidden)
        grads = {"w2": hidden.T @ dz, "b2": dz.sum(axis=0),
                 "w1": embedded.T @ dh, "b1": dh.sum(axis=0),
                 "embedding": np.zeros_like(p["embedding"])}
        de = (dh @ p["w1"].T).reshape(batch_size, self.CONTEXT, self.EMBED)
        np.add.at(grads["embedding"], x.ravel(), de.reshape(-1, self.EMBED))
        self.steps += 1
        for name, grad in grads.items():
            np.clip(grad, -1.0, 1.0, out=grad)
            self.m[name] *= 0.9
            self.m[name] += 0.1 * grad
            self.v[name] *= 0.999
            self.v[name] += 0.001 * grad * grad
            estimate = self.m[name] / (1 - 0.9 ** self.steps)
            variance = self.v[name] / (1 - 0.999 ** self.steps)
            p[name] -= 0.002 * estimate / (np.sqrt(variance) + 1e-8)
        self.loss = loss
        return loss

    def generate(self, prompt: str, length: int = 240, temperature: float = 0.65,
                 stop=None) -> str:
        if not 1 <= length <= 2000 or not 0.1 <= temperature <= 2.0:
            raise ValueError("Invalid generation settings")
        context = bytearray((bytes(self.CONTEXT) + prompt.encode("utf-8"))[-self.CONTEXT:])
        result = bytearray()
        # ASCII code only at output: never emit broken UTF-8, control or terminal codes.
        allowed = np.array([9, 10] + list(range(32, 127)))
        p = self.params
        for _ in range(length):
            if stop is not None and stop.is_set():
                break
            x = np.frombuffer(bytes(context), dtype=np.uint8)
            hidden = np.tanh(p["embedding"][x].reshape(-1) @ p["w1"] + p["b1"])
            logits = (hidden @ p["w2"] + p["b2"])[allowed] / temperature
            probs = np.exp(logits - logits.max())
            probs /= probs.sum()
            token = int(self.rng.choice(allowed, p=probs))
            result.append(token)
            context = context[1:] + bytes([token])
        return result.decode("ascii")

    def dump(self) -> bytes:
        meta = json.dumps({"version": self.VERSION, "steps": self.steps,
                           "loss": self.loss, "rng": self.rng.bit_generator.state})
        arrays = {"meta": np.array(meta)}
        for group, values in (("p", self.params), ("m", self.m), ("v", self.v)):
            arrays.update({group + "_" + k: v for k, v in values.items()})
        out = io.BytesIO()
        np.savez_compressed(out, **arrays)
        return out.getvalue()

    @classmethod
    def load(cls, blob: bytes):
        model = cls()
        with np.load(io.BytesIO(blob), allow_pickle=False) as archive:
            meta = json.loads(str(archive["meta"].item()))
            if meta["version"] != cls.VERSION:
                raise ValueError("Unsupported checkpoint version")
            for group, values in (("p", model.params), ("m", model.m), ("v", model.v)):
                for name, expected in values.items():
                    value = archive[group + "_" + name]
                    if value.shape != expected.shape or not np.isfinite(value).all():
                        raise ValueError("Invalid checkpoint: " + name)
                    values[name] = value.astype(np.float32)
            model.steps, model.loss = int(meta["steps"]), float(meta["loss"])
            model.rng.bit_generator.state = meta["rng"]
        return model
