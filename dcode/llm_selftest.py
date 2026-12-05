"""Real CPU forward/backward/persistence tests; tiny offline or shipped pretrained model."""
import argparse
import gc
import json
from pathlib import Path
import tempfile
from threading import Event

try:
    from .chat_store import ChatStore
    from .llm_engine import InstructionLearner, load_base, MODEL_ID
except ImportError:
    from chat_store import ChatStore
    from llm_engine import InstructionLearner, load_base, MODEL_ID


def check(directory, real=False):
    import torch
    from peft import get_peft_model_state_dict
    torch.set_num_threads(2)
    def factory():
        torch.manual_seed(42)
        if real:
            return load_base(directory, lambda text: print(text, flush=True))
        from transformers import Qwen2Config, Qwen2ForCausalLM
        # Same architecture and LoRA targets as production, but no download in unit tests.
        from tokenizers import Tokenizer, models, pre_tokenizers
        from transformers import PreTrainedTokenizerFast
        vocab = {"[UNK]": 0, "[EOS]": 1, "def": 2, "return": 3, "add": 4, "a": 5, "b": 6,
                 "user": 7, "assistant": 8, "system": 9, "+": 10, "(": 11, ")": 12, ":": 13}
        raw = Tokenizer(models.WordLevel(vocab, unk_token="[UNK]"))
        raw.pre_tokenizer = pre_tokenizers.Whitespace()
        tok = PreTrainedTokenizerFast(tokenizer_object=raw, unk_token="[UNK]", eos_token="[EOS]")
        tok.chat_template = "{% for message in messages %}{{message['role'] + ': ' + message['content'] + '\n'}}{% endfor %}{% if add_generation_prompt %}assistant: {% endif %}"
        config = Qwen2Config(vocab_size=len(vocab), hidden_size=32, intermediate_size=64,
                             num_hidden_layers=2, num_attention_heads=2, num_key_value_heads=2,
                             max_position_embeddings=2048, eos_token_id=1)
        return tok, Qwen2ForCausalLM(config)
    tok, base = factory()
    store = ChatStore(directory)
    learner = InstructionLearner(base, tok, store)
    prompt = "Write a Python function that adds two numbers."
    if real:
        answer = learner.generate(prompt, [], 24, Event(), lambda text: None)
        assert answer.strip(), "Pretrained model produced no answer"
    else:
        answer = "def add(a, b): return a + b"
    before = {k: v.detach().clone() for k, v in get_peft_model_state_dict(learner.model).items()}
    turn_id = store.add(prompt, "def add(a, b):\n    return a + b\n", learn=True)
    assert learner.train_pair(store.pending(), Event(), max_tokens=32)
    after = {k: v.detach().clone() for k, v in get_peft_model_state_dict(learner.model).items()}
    assert any(not torch.equal(before[k], after[k]) for k in before), "No real weight update"
    assert learner.steps == 1 and store.pending() is None
    trainable = sum(p.numel() for p in learner.trainable)
    loss = learner.loss
    del learner, base
    gc.collect()
    store.close()
    store = ChatStore(directory)
    tok, base = factory()
    restored = InstructionLearner(base, tok, store)
    assert restored.steps == 1
    actual = get_peft_model_state_dict(restored.model)
    for key in after:
        assert torch.equal(after[key], actual[key]), "Adapter was not restored exactly"
    assert store.history()[-1][0] == turn_id
    store.close()
    return dict(ok=True, real_model=real, model=MODEL_ID if real else "tiny-random-Qwen2-test-only",
                actual_backward=True, weights_changed=True, adapter_restored=True,
                steps=1, loss=loss, trainable_parameters=trainable, answer_chars=len(answer))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--real-model", action="store_true")
    parser.add_argument("--report", required=True, type=Path)
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory(prefix="dcode-lora-") as temp:
            result = check(Path(temp), args.real_model)
    except Exception:
        import traceback
        result = dict(ok=False, error=traceback.format_exc())
    args.report.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result), flush=True)
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
