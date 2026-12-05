"""Deterministic fake transport used ONLY by --smoke-test for GUI testing.

Real LoRA and pretrained-model tests run separately with --llm-self-test.
"""
from queue import Queue
from threading import Event, Thread


class FakeChatClient(Thread):
    def __init__(self, directory):
        super().__init__(daemon=False)
        self.events, self.finished = Queue(), Event()

    def run(self):
        self.events.put(dict(kind="ready", history=[], steps=0, loss=None, turns=0, pending=0))
        self.finished.wait()
        self.events.put(dict(kind="stopped"))

    def send(self, kind, **payload):
        if kind == "generate":
            text = "def add(a, b):\n    return a + b\n"
            self.events.put(dict(kind="token", text=text))
            self.events.put(dict(kind="answer", id=1, text=text, cancelled=False))
            self.events.put(dict(kind="idle"))
        if kind == "exit":
            self.finished.set()
        return True

    def stop(self):
        self.finished.set()

    def force_stop(self):
        self.finished.set()
