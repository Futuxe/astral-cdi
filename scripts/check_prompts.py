"""Test one-shot prompt replies with a fake clock and harmless, isolated action."""
import ast
import sys
import types
from pathlib import Path
from unittest.mock import Mock

src = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0,str(src))
from astral.voice_gate import PendingAnswer, short_reply

clock = [50.0]
window = PendingAnswer(lambda:clock[0])
assert not window.peek() and not window.take("old")
window.arm("first")
assert window.peek() == "first"
clock[0] += 12
assert window.peek() is None and not window.take("first")
window.arm("second")
assert not window.take("first") and window.take("second")
assert not window.take("second")
window.arm("last")
window.arm(None)
assert not window.take("last")
for phrase in ("yes", "YES!", "yes, please"):
    assert short_reply(phrase) == "yes"
for phrase in ("no", "No.", "cancel"):
    assert short_reply(phrase) == "no"
for phrase in ("sure", "maybe", "yes but no", "not yes", "", "yesterday"):
    assert not short_reply(phrase)

tree = ast.parse((src/"astral/server/astral_brain.py").read_text(encoding="utf-8"))
selected = [n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in {"_ticket","_answer_prompt"}]
drafts = {"desktop":{"ts":100.0}}
run = Mock(return_value="OK")
scope = dict(_DRAFTS=drafts, _confirm_pending=lambda _:True, _approved=run,
             _unverified_spoken_reply=lambda *_:False, _UNVERIFIED="not verified")
exec(compile(ast.Module(body=selected,type_ignores=[]),"prompt","exec"),scope)
def answer(ticket,text,conversation="desktop"):
    return scope["_answer_prompt"](types.SimpleNamespace(conversation_id=conversation,spoken=True,
            confirmation=ticket,messages=[{"role":"user","content":text}]))
answer("100.0","yes","different-client")
answer("old","yes")
answer("100.0","yes and more")
scope["_unverified_spoken_reply"] = lambda *_: True
assert answer("100.0","yes") == "not verified"
run.assert_not_called()
scope["_unverified_spoken_reply"] = lambda *_: False
assert answer("100.0","no") == "Cancelled."
answer("100.0","yes")
run.assert_not_called()
drafts["desktop"] = {"ts":101.0}
assert answer("101.0","yes") == "OK"
answer("101.0","yes")
run.assert_called_once()
print("One-shot confirmation, cancellation, expiry, voice verification and stale answer tests passed")

