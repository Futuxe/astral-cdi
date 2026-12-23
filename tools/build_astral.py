"""Build the independent Astral edition from one immutable upstream tree.

Reads plain files only. Nothing from upstream is imported or run here.
The line ranges in this patch are 1-based positions in the pinned revision.
A different revision requires reviewing the source and updating the patch.
"""
import ast
import json
import re
import sys
import tomllib
from pathlib import Path

REV = "0c8f90519aee8a6ea77cd10dbff88c2fad370f8f"
EXTRA = Path(__file__).resolve().parent / "edition"
SKIP = {
    "src/ultron/server/bugbounty.py", "desktop/src-tauri/binaries/ollama-aarch64-apple-darwin",
    "configs/ultron/examples/full-system-access.toml", "REVIEW.md", "SECURITY-ASSESSMENT.md",
    "README.md", "CHANGELOG.md", "CONTRIBUTING.md", "render.yaml",
}
SKIP_DIRS = {".git", ".github", "android", "assets"}
UPSTREAM = "codeWithNitish01/OpenUltron"


def brand(s):
    # Keep upstream repository links, author identity and dependency URLs intact.
    def part(m):
        word = m[0]
        if word.startswith(("codeWith", "https://github.com/codeWith")):
            return word
        if word.isupper():
            return "ASTRAL"
        if word.islower():
            return "astral"
        return "Astral"

    s = s.replace("U·L·T·R·O·N", "A·S·T·R·A·L").replace("Ul-tron", "As-tral")
    return re.sub(r"codeWithNitish01/OpenUltron|(?:Open)?Ultron", part, s, flags=re.I)


def edit(text, *edits):
    lines = text.splitlines(keepends=True)
    limit = len(lines) + 1
    for start, end, *replacement in sorted(edits, reverse=True):
        if not (1 <= start <= end < limit):
            raise ValueError(f"Bad or overlapping patch at {start}-{end}")
        limit = start
        lines[start-1:end] = [replacement[0] + "\n"] if replacement else []
    return "".join(lines)


def brain_edits():
    return [
        (1032,1032, '        "Say yes to send or no to cancel."'),
        (1976,1976, '''    spoken: bool = False
    confirmation: str | None = None


def _ticket(conv):
    draft = _DRAFTS.get(conv)
    return str(draft["ts"]) if draft and _confirm_pending(conv) else None


def _answer_prompt(req):
    # A one-word answer can only act on the exact proposal heard by this client.
    from astral.voice_gate import short_reply
    conv = req.conversation_id
    raw = req.messages[-1].get("content", "") if req.messages else ""
    if not req.messages or req.messages[-1].get("role") != "user" or not isinstance(raw, str):
        return "Please repeat your command."
    answer = short_reply(raw)
    if not answer or not req.confirmation or req.confirmation != _ticket(conv):
        return "That confirmation is no longer active."
    if _unverified_spoken_reply(conv, req.spoken, [{"role": "user", "content": answer}]):
        return _UNVERIFIED.strip()
    draft = _DRAFTS.get(conv)
    if draft is None or str(draft.get("ts")) != req.confirmation:
        return "That confirmation is no longer active."
    if _DRAFTS.pop(conv, None) is not draft:
        return "The action has changed. Please ask again."
    if answer == "no":
        return "Cancelled."
    return _approved(conv, draft, "yes") or "No action taken."'''),
        (2050,2050, '''    if req.confirmation is not None:
        return {"text": _answer_prompt(req), "draft_pending": False}
    if _unverified_spoken_reply(req.conversation_id, req.spoken, req.messages):'''),
        (2056,2056, '''    return {"text": text, "draft_pending": pending, "confirmation": _ticket(req.conversation_id)}'''),
        (2072,2072, '''        if req.confirmation is not None:
            yield _answer_prompt(req)
            return
        if _unverified_spoken_reply(req.conversation_id, req.spoken, req.messages):'''),
        (2106,2106, '''                    yield event_frame(item)
            if req.events and (ticket := _ticket(req.conversation_id)):
                yield event_frame({"type":"confirmation", "ticket":ticket})'''),
    ]


def tray_edits():
    return [
        (41,41, '''from astral.voice_gate import PendingAnswer, short_reply
from astral import voice_id'''),
        (411,413, '''        self.q = queue.Queue()
        self.ready = queue.Queue()
        self.confirmation = PendingAnswer()
        self.synthesizing = False'''),
        (425,425,'    def say(self, text: str, ticket=None) -> None:'),
        (428,428,'            self.q.put((self.gen, text, ticket))'),
        (433,433,'''        self.gen += 1
        self.confirmation.arm(None)'''),
        (447,447,'        return self.synthesizing or self.busy or not self.q.empty() or not self.ready.empty()'),
        (465,465,'            gen, text, ticket = self.q.get()'),
        (468,469,'''            self.synthesizing = True
            audio = None
            if self.s["private_voice"]:
                try:
                    from astral.local_voice import render
                    audio = render(text)
                except Exception:
                    log.warning("Local neural voice unavailable, using Windows speech", exc_info=True)
            else:'''),
        (477,477,'''            self.ready.put((gen, text, audio, ticket))
            self.synthesizing = False'''),
        (485,485,'            gen, text, audio, ticket = self.ready.get()'),
        (497,497,'''                        self._local(text, gen)
                    if ticket and gen == self.gen and self.s["listening"]:
                        self.confirmation.arm(ticket)'''),
        (541,541,'    def ask(self, text: str, on_text=None, ticket=None) -> str:'),
        (553,579,'''        pending_ticket = None
        try:
            r = httpx.post(
                f"{API}/v1/astral/reply", timeout=180,
                json={"conversation_id": "desktop", "messages": messages,
                      "spoken": True, "confirmation": ticket},
            )
            r.raise_for_status()
            payload = r.json()
            full = payload["text"]
            pending_ticket = payload.get("confirmation")
        except Exception as exc:
            log.warning("Assistant request failed: %s", exc)
            full = "I couldn't reach the assistant. Please check the server."
        if gen == self.mouth.gen:
            self.mouth.say(_persona(full), ticket=pending_ticket)'''),
        (724,724,'''                ticket = mouth.confirmation.peek()
                frames, quiet, peak = [chunk], 0, level'''),
        (746,746,'''                answer = ticket if ticket and short_reply(heard) else None
                if (not echoing and not mouth.speaking and time.time() - mouth.last_spoke > 0.6
                        and (_WAKE_PREFIX.match(heard) or answer) and voice_id.is_owner(audio)):
                    if answer and not mouth.confirmation.take(answer):
                        continue'''),
        (749,761, "                    self._hear(stream, stt, frames, noise, answer)"),
        (766,766, '                    "speaking" if mouth.speaking else "follow" if mouth.confirmation.peek() else "idle"'),
        (769,769, "    def _hear(self, stream, stt, frames, noise, ticket=None) -> None:"),
        (797,797,'            initial_prompt=None if ticket else _STT_HINTS,'),
        (801,807,'''        if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
            return
        if ticket:
            text = short_reply(text)
        else:
            prefix = _WAKE_PREFIX.match(text)
            if not prefix:
                return
            text = text[prefix.end():].strip()
        if not text or _HALLUCINATION.match(text):
            return'''),
        (813,813,'        if not ticket and self.app.mouth.echo(text):'),
        (821,821,'''        threading.Thread(target=self.app.brain.ask, args=(text,), kwargs={"ticket":ticket}, daemon=True).start()'''),
        (1234,1234,'        "follow": "Astral: say yes or no",'),
        (1369,1369,'                "Offline voice (George or Windows)",'),
    ]


def panel_edits():
    return [
        (538,538,"    const prompt = useRef({ ticket: '', expires: 0 });"),
        (907,907,"""    prompt.current = { ticket: '', expires: 0 };
    runIdRef.current++;"""),
        (926,926,"""      const runId = ++runIdRef.current;
      const confirmation = spoken && shortAnswer(text, prompt.current.expires, performance.now())
        ? prompt.current.ticket : undefined;
      prompt.current = { ticket: '', expires: 0 };
      let nextTicket = '';"""),
        (1080,1080,"""              conversation_id: 'voice',
              confirmation,"""),
        (1093,1093,"""            if (runId !== runIdRef.current) return;
            if ('ticket' in ev && String(ev.type) === 'confirmation' && typeof ev.ticket === 'string') {
              nextTicket = ev.ticket;
              return;
            }"""),
        (1170,1170,"""      if (nextTicket && streamRef.current) {
        prompt.current = { ticket: nextTicket, expires: performance.now() + 12000 };
        say({role: 'system', text: 'Say yes or no within 12 seconds.'});
      }"""),
        (1241,1241,"""      if (settingsRef.current.autoListen || settingsRef.current.wakeWord) {
        const answer = shortAnswer(said, prompt.current.expires, performance.now());
        const command = answer || wakeCommand(said);
        if (!command) {
          if (phaseRef.current === 'listening' || phaseRef.current === 'thinking') resume();
          return;
        }
        orbBeat('wakeAt');
        said = command;
      }"""),
        (1286,1286,"""      if (!source || streamRef.current !== source) return;
      const said = (text || '').trim();
      if ((settingsRef.current.wakeWord || settingsRef.current.autoListen) &&
          !wakeCommand(said) && !shortAnswer(said, prompt.current.expires, performance.now())) return resume();"""),
        (1345,1345,"""    prompt.current = { ticket: '', expires: 0 };
    void stopRecorder();"""),
        (1351,1351,"""    if (phaseRef.current === 'listening' || phaseRef.current === 'thinking') go('idle');"""),
    ]


def overlay(s, overrides, *base):
    replaced = {item[0] for item in overrides}
    return edit(s, *overrides, *(item for item in base if item[0] not in replaced))



def desktop(s):
    return overlay(s, tray_edits(),
        (2, 2, 'and optionally listening for "Astral".'),
        (8, 12, """- The tray uses local Whisper. Each command must begin with Astral.
  It sends only the resulting command text to the local assistant server."""),
        (59, 59, '    "listening": False,'),
        (60, 60, '    "private_voice": True,'),
        (64, 64),
        (73, 79, r'''# Standalone wake word at the start of an utterance, optionally after a greeting.
_WAKE_PREFIX = re.compile(
    r"""^[\s,.:;!?“"‘'—-]*(?:(?:hey|hi|okay|ok)[\s,.:;!?—-]+)?astral(?=$|[\s,.:;!?“”"'’—-])[\s,.:;!?“”"'’—-]*""",
    re.I,
)
_STT_HINTS = "Astral, calendar, reminder, timer, music, weather, focus, volume."'''),
        (657, 657),
        (663, 667, '''        wake = stt = None
        while True:
            self.restart.clear()
            if not self.app.s["listening"] or self.app.hud_listening:
                self.app.set_state("paused")
                self.restart.wait(0.25)
                continue
            if wake is None:
                self.app.set_state("starting")
                try:
                    wake, stt = self._models()
                except Exception:
                    log.exception("Local voice models unavailable")
                    self.app.set_state("error")
                    self.restart.wait(10)
                continue'''),
        (706, 708, '''            if not s["listening"] or self.app.hud_listening:
                return'''),
        (710, 714),
        (719, 723, "            if loud:"),
        (727, 727, '''                while len(frames) < 20 and quiet < 6:
                    if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
                        return'''),
        (746, 746, '                if not echoing and _WAKE_PREFIX.match(heard) and voice_id.is_owner(audio):'),
        (749, 761, "                    self._hear(stream, stt, frames, noise)"),
        (766, 766, '                    "speaking" if mouth.speaking else "idle"'),
        (769, 769, "    def _hear(self, stream, stt, frames, noise) -> None:"),
        (773, 773, '''        while time.time() - start < 20:
            if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
                return'''),
        (784, 786), (790, 791),
        (801, 807, '''        if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
            return
        prefix = _WAKE_PREFIX.match(text)
        if not prefix:
            return
        text = text[prefix.end():].strip()
        if not text or _HALLUCINATION.match(text):
            return'''),
        (820, 820, '''        if self.restart.is_set() or not s["listening"] or self.app.hud_listening:
            return'''),
        (1330, 1331, '''            if key == "listening":
                self.ears.restart.set()
                if not self.s[key]:
                    self.mouth.stop()'''),
        (1516, 1517, '''            _WAKE_PREFIX.match(" Hey Astral")
            and _WAKE_PREFIX.match("Astral.")
            and not _WAKE_PREFIX.match("Astrally")'''),
    )


def hud(s):
    result = overlay(s, panel_edits(),
        (89, 90, """  ears: 'whisper',
  lang: 'en-US',"""),
        (100, 100, '  wakeWord: true,'),
        (114, 114),
        (142, 142, """    if (saved.autoListen) Object.assign(saved, { wakeWord: true, ears: 'whisper' });
    return { ...DEFAULTS, ...saved };"""),
        (462, 476), (538, 538), (549, 549),
        (688, 688, '   * mix of the microphone and speaker slips'),
        (781, 781, """        if ((!settingsRef.current.wakeWord || wakeCommand(live)) &&
            (STOP_WORDS.test(live) || isBargeIn(live, spokenRef.current))) bargeRef.current();"""),
        (1170, 1170), (1172, 1172),
        (1241, 1241, """      if (settingsRef.current.autoListen || settingsRef.current.wakeWord) {
        const command = wakeCommand(said);
        if (!command) {
          if (phaseRef.current === 'listening' || phaseRef.current === 'thinking') resume();
          return;
        }
        orbBeat('wakeAt');
        said = command;
      }"""),
        (1258, 1267),
        (1280, 1280, """    const source = streamRef.current;
    const blob = await stopRecorder();"""),
        (1286, 1286, """      if (!source || streamRef.current !== source) return;
      const said = (text || '').trim();
      if ((settingsRef.current.wakeWord || settingsRef.current.autoListen) && !wakeCommand(said)) return resume();"""),
        (1442, 1442, """    if (next) {
      if (streamRef.current) stopMic();
      settingsRef.current = { ...settingsRef.current, autoListen: true, wakeWord: true, ears: 'whisper' };
    }
    update(next ? { autoListen: true, wakeWord: true, ears: 'whisper' } : { autoListen: false });"""),
        (1620, 1625, """    listening: settings.wakeWord ? 'Listening for “Astral”' : 'Listening',"""),
        (1751, 1751, '            Based on OpenUltron · Nitish'),
        (1768, 1768, '''          {!onPhone() && <AstralFullscreen />}
          <button className="jv-icon" onClick={openActions} aria-label="Activity log" title="Everything Astral did">'''),
        (1956, 1985),
        (2194, 2194, """              <select value={settings.ears} disabled={settings.autoListen} onChange={(e) => update({ ears: e.target.value as Settings['ears'] })}>"""),
        (2290, 2290, '              Hands-free · start local Whisper with this window'),
        (2293, 2294, '''              <input type="checkbox" checked={settings.wakeWord} disabled={settings.autoListen} onChange={(e) => update({ wakeWord: e.target.checked })} />
              Start each command with “Astral”'''),
        (2522, 2533)
    )
    return """import { AstralFullscreen } from '../components/AstralFullscreen';
import { wakeCommand, shortAnswer } from '../lib/astralWake';
""" + result


def patch(path, s):
    if path == "src/ultron/server/ultron_brain.py":
        return edit(s, *brain_edits(), (484,489), (527,530), (536,536), (564,567), (1506,1512),
                    (1549,1549,s.splitlines()[1548].replace("bug bounty|","")),
                    (2150,2160), (2478,2525))
    if path == "src/ultron/ultron_voice.py":
        return edit(s,(81,81,'''    """Use the verified voice pack for English. No online fallback without opt-in."""
    if os.environ.get("ASTRAL_ONLINE_VOICE") != "1":
        from astral.local_voice import render
        audio = render(text)
        if audio is None:
            raise RuntimeError("Run Setup Astral.cmd to install the offline voice")
        return audio'''))
    if path == "scripts/regress.py":
        return s.replace(', "bugbounty"', '')
    if path == "tests/server/test_browser_control_isolation.py":
        return edit(s, (127,202))
    if path == "src/ultron/ultron_desktop.py":
        return desktop(s)
    if path == "frontend/src/pages/UltronPage.tsx":
        return hud(s)
    if path == "frontend/src/components/UltronTour.tsx":
        return edit(s, (21,21))
    if path == "frontend/src/lib/phone.ts":
        return edit(s, (15,15,"import type { Paid, Provider } from './brain';"),
                    (91,91,"  const { address, key, standalone } = loadLink();"),
                    (107,107,"  if (ok && !was) await flushQueue();"))
    if path == "frontend/src/lib/brain.ts":
        return edit(s, (2,3," * The phone uses its own providers or a local model."),
                    (80,106,'''/** Compatibility for legacy settings. Provider credentials stay on the PC. */
export async function copyPcKeys(_address: string, _key: string, _includePaid = false): Promise<boolean> {
  return false;
}'''))
    if path == "frontend/src/App.tsx":
        return edit(s, (18,18), (194,194))
    if path == "frontend/src/main.tsx":
        return edit(s, (11,11), (35,37))
    if path == "frontend/src-tauri/tauri.conf.json":
        d = json.loads(s)
        d["plugins"].pop("updater", None)
        return json.dumps(d, indent=2) + "\n"
    if path == "pyproject.toml":
        return s.replace('name = "OpenJarvis"', 'name = "astral-assistant"').replace("bugbounty,", "")
    if path == "uv.lock":
        return s.replace('"openjarvis"', '"astral-assistant"')
    if path == "src/ultron/__init__.py":
        return s.replace('_pkg_version("openjarvis")', '_pkg_version("astral-assistant")')
    return s


def label(path, body):
    # Keep notices in changed source files, including those with a shebang.
    kind = Path(path).suffix
    prefix = {".py":"#", ".sh":"#", ".ps1":"#", ".ts":"//", ".tsx":"//", ".js":"//",
              ".rs":"//", ".kt":"//", ".toml":"#", ".yaml":"#", ".yml":"#", ".mjs":"//"}
    if kind not in prefix or body.startswith("\ufeff"):
        return body
    notice = prefix[kind] + " Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.\n"
    if body.startswith("#!"):
        a, _, b = body.partition("\n")
        return a + "\n" + notice + b
    return notice + body


def adapt(path, data):
    if Path(path).name.lower() in {"license", "notice", "copying", "authors", "credits", "license.md", "license.txt"}:
        return data
    if b"\x00" in data or path.endswith((".png",".webp",".gif",".jpg",".woff2",".ico",".ttf",".pdf")):
        return data
    try:
        original = data.decode()
    except UnicodeError:
        return data
    s = brand(patch(path, original))
    if path == "frontend/src/pages/UltronPage.tsx":
        s = s.replace("Based on Astral · Nitish", "Based on OpenUltron · Nitish")
    if s != original:
        s = label(path, s)
    if path.endswith(".cmd"):
        s = s.replace("\r\n","\n").replace("\n","\r\n")
    return s.encode()


def build(src, dst):
    dst.mkdir(parents=True, exist_ok=False)
    touched, seen = [], set()
    for path in sorted(src.rglob("*")):
        name = path.relative_to(src).as_posix()
        if name.split("/")[0] in SKIP_DIRS or name in SKIP or name.endswith(".tsbuildinfo"):
            continue
        if path.is_symlink() or ".git" in path.relative_to(src).parts:
            raise ValueError(f"Unexpected link or repository at {name}")
        if not path.is_file():
            continue
        renamed = brand(name)
        if renamed.casefold() in seen:
            raise ValueError(f"Windows path collision at {renamed}")
        seen.add(renamed.casefold())
        if path.name in {".env", ".gitmodules", ".gitattributes"}:
            raise ValueError(f"Review {name} before publishing")
        target = dst / renamed
        target.parent.mkdir(parents=True, exist_ok=True)
        data = path.read_bytes()
        new = adapt(name, data)
        target.write_bytes(new)
        if path.stat().st_mode & 0o111:
            target.chmod(0o755)
        if renamed != name or new != data:
            touched.append(renamed)
    for name, dest in [("README.md", ""), ("Setup Astral.cmd", ""), ("check_voice.py","scripts"),
                       ("voice_gate.py","src/astral"), ("local_voice.py","src/astral"),
                       ("AstralFullscreen.tsx","frontend/src/components"),
                       ("astralWake.ts","frontend/src/lib")]:
        body = (EXTRA / name).read_text()
        if name.endswith(".cmd"):
            body = body.replace("\n","\r\n")
        (dst / dest / name).write_bytes(body.encode())
    if (EXTRA.parents[1] / "ios").exists():
        import shutil
        shutil.copytree(EXTRA.parents[1] / "ios", dst / "ios")
    (dst / "ASTRAL-CHANGES.md").write_text(
        f"# Astral edition\n\nBased on {UPSTREAM} at {REV}. See LICENSE and NOTICE.\n\n"
        "The files listed below have been renamed or modified for Astral. Changes include "
        "the application name, namespaces, private profile, commands, desktop voice activation, "
        "a fullscreen control and phone pairing. The upstream Windows and frontend launchers "
        "have been adapted. The upstream Android app, recon module, provider key export, "
        "repository automation, promotional assets and bundled macOS executable are excluded.\n\n"
        "## Adapted files\n\n" + "".join(f"- `{path}`\n" for path in touched))
    print(f"{len(seen)} source files retained, {len(touched)} adapted")


def check(src, dst):
    for name in ("NOTICE","LICENSE"):
        assert (src / name).read_bytes() == (dst / name).read_bytes()
    assert not (dst / ".github").exists()
    assert (dst / "Start Astral.cmd").is_file()
    assert (dst / "src/astral/launcher.py").is_file()
    assert (dst / "configs/astral/prompts/personas/astral.md").is_file()
    assert (dst / "frontend/src/pages/AstralPage.tsx").is_file()
    assert json.loads((dst/"frontend/package.json").read_text())["name"] == "astral-chat"
    assert json.loads((dst/"frontend/src-tauri/tauri.conf.json").read_text())["identifier"] == "com.astral.desktop"
    assert "astral-desktop" in tomllib.loads((dst / "pyproject.toml").read_text())["project"]["optional-dependencies"]
    assert any(p["name"]=="astral-assistant" for p in tomllib.loads((dst/"uv.lock").read_text())["package"])
    count = 0
    for p in (dst/"src/astral").rglob("*.py"):
        compile(p.read_bytes(), str(p), "exec")
        count += 1
    print(f"Compiled {count} Python modules without importing them")
    assert count > 200
    brain = (dst / "src/astral/server/astral_brain.py").read_text()
    assert "bugbounty" not in brain.lower() and "/phone/keys" not in brain
    assert '"/v1/astral/reply"' in brain
    assert 'HEADER = "x-astral-phone"' in (dst/"src/astral/phone_link.py").read_text()
    desktop_text = (dst / "src/astral/astral_desktop.py").read_text()
    assert '"listening": False' in desktop_text and 'wake_word=False' not in desktop_text
    values = {n.targets[0].id:n.value for n in ast.parse(desktop_text).body
              if isinstance(n,ast.Assign) and isinstance(n.targets[0],ast.Name)}
    wake = re.compile(ast.literal_eval(values["_WAKE_PREFIX"].args[0]), re.I)
    for phrase in ("Hey Astral, time", "ASTRAL time", "Okay, Astral. time"):
        assert wake.sub("",phrase) == "time"
    for phrase in ("Hi", "Ultron", "astrally", "tell Astral", "heyastral", "Jarvis", "skip", "Altron"):
        assert not wake.match(phrase)
    print("Desktop wake, opt-in, namespace, pairing and credit checks passed")
    for p in dst.rglob("*"):
        if not p.is_file() or p.suffix not in (".py", ".ts", ".tsx", ".rs", ".md", ".sh", ".html"):
            continue
        if p.name == "ASTRAL-CHANGES.md":
            continue
        content = p.read_text(errors="ignore")
        for pattern in (r"bug.?bounty|\breconnaissance\b", r"\b(?:altron|iron ?tron|ultran|alltron)\b", r"\b(?:open ?)?ultron\b"):
            lines = [i for i,l in enumerate(content.splitlines(),1) if re.search(pattern,l,re.I) and "OpenUltron" not in l]
            if lines:
                print("Review", p.relative_to(dst), pattern, lines[:12])


if __name__ == "__main__":
    src, dst = map(Path, sys.argv[1:])
    build(src, dst)
    check(src, dst)

