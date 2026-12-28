"""Non-modal voice editor. Opened and updated only by the floating widget's Tk thread."""
from __future__ import annotations

import tkinter as tk
from pathlib import Path
from tkinter import filedialog

from astral import tray_voice, voice_clips

BG, PANEL, FIELD = "#07111d", "#0f2030", "#1a3447"
INK, SUBTLE, CYAN, WARN = "#f4fbff", "#adcadb", "#57e5f5", "#ffba85"
SAMPLE = "Good morning. Astral is online. Your briefing is ready."
SLOTS = {
    "startup": ("Startup", "Astral online."),
    "ready": ("Listening", "I'm listening."),
}


def show(root, app, directory, save):
    studio = getattr(root, "_astral_studio", None)
    if studio is None or not studio.win.winfo_exists():
        studio = Studio(root, app, directory, save)
        root._astral_studio = studio
    studio.win.deiconify()
    studio.win.lift()
    studio.win.focus_set()
    return studio


class Studio:
    def __init__(self, root, app, directory: Path, save):
        self.app, self.directory, self.save = app, directory, save
        self.win = win = tk.Toplevel(root, bg=BG)
        win.title("Astral  /  Voice Studio")
        win.withdraw()
        win.resizable(False, False)
        win.bind("<Escape>", lambda _: win.destroy())
        self.clips = {k: voice_clips.load(directory, k) for k in SLOTS}
        self.changed = set()
        self.status = tk.StringVar(win)
        self.paused = tk.BooleanVar(win, value=bool(app.s.get("pause_after_wake")))
        self.activate = tk.BooleanVar(win, value=tray_voice.selected(app.s) == tray_voice.MIX)
        a, b, amount = tray_voice.blend(app.s)
        self.first = tk.StringVar(win, value=tray_voice.PACK[a])
        self.second = tk.StringVar(win, value=tray_voice.PACK[b])
        self.amount = tk.IntVar(win, value=amount)
        self.balance = tk.StringVar(win)
        self.names = {}

        # Keep the action bar visible even with large Windows display scaling.
        viewport = tk.Canvas(win, background=BG, highlightthickness=0)
        content = tk.Frame(viewport, bg=BG)
        viewport.create_window(0, 0, anchor="nw", window=content)
        self.label(content, "VOICE STUDIO", size=16, strong=True).pack(anchor="w", padx=20, pady=(16, 0))
        self.label(content, "Windows tray   /   Offline English voices", SUBTLE).pack(anchor="w", padx=20, pady=(1, 12))

        pack = tk.Frame(content, bg=PANEL, padx=14, pady=12)
        pack.pack(fill="x", padx=18)
        line = self.row(pack)
        self.label(line, "Custom mix", strong=True).pack(side="left")
        tk.Label(line, textvariable=self.balance, bg=PANEL, fg=CYAN, font=("Consolas", 11)).pack(side="right")
        line = self.row(pack, 6)
        for side, variable in (("left", self.first), ("right", self.second)):
            option = tk.OptionMenu(line, variable, *tray_voice.PACK.values())
            option.configure(font=("Segoe UI", 10), bg=FIELD, fg=INK, width=16, anchor="w",
                             bd=0, highlightthickness=0, activebackground=CYAN, activeforeground=BG)
            option["menu"].configure(font=("Segoe UI", 10), bg=FIELD, fg=INK,
                                     activebackground=CYAN, activeforeground=BG)
            option.pack(side=side)
            variable.trace_add("write", self.refresh)
        self.amount.trace_add("write", self.refresh)
        tk.Scale(pack, orient="horizontal", from_=5, to=95, resolution=5, variable=self.amount,
                 bg=CYAN, troughcolor=FIELD, activebackground=CYAN, highlightthickness=0,
                 showvalue=False, bd=0, width=14, sliderlength=18, relief="flat",
                 sliderrelief="flat", fg=CYAN).pack(fill="x", pady=6)
        line = self.row(pack)
        self.check(line, "Use for replies", self.activate).pack(side="left")
        self.button(line, "Preview mix", self.preview_mix).pack(side="right")
        self.label(pack, "The first voice sets the accent. Change speed in the tray.", SUBTLE, size=9).pack(anchor="w", pady=(6, 0))

        cues = tk.Frame(content, bg=PANEL, padx=14, pady=12)
        cues.pack(fill="x", padx=18, pady=(10, 0))
        self.label(cues, "My recordings", strong=True).pack(anchor="w")
        self.label(cues, "WAV, MP3 or FLAC up to 8 MB. Saved on this PC.", SUBTLE, size=9).pack(anchor="w")
        for key, (title, _) in SLOTS.items():
            line = self.row(cues, 8)
            self.names[key] = tk.StringVar(win)
            self.label(line, title, size=10).pack(side="left")
            tk.Label(line, textvariable=self.names[key], bg=PANEL, fg=SUBTLE, font=("Segoe UI", 9)).pack(side="left", padx=6)
            for label, fn in (("Reset", self.reset), ("Play", self.play), ("Choose", self.choose)):
                self.button(line, label, lambda k=key, action=fn: action(k)).pack(side="right", padx=(5, 0))
        self.check(cues, "Pause after “Astral”", self.paused).pack(anchor="w", pady=(12, 0))
        self.label(cues, "When Listening is on, say “Astral” and wait for the cue.\nThe next phrase within 6 seconds becomes one request.",
                   SUBTLE, size=9).pack(anchor="w", pady=(2, 0))
        self.refresh()
        content.update_idletasks()
        width, height = content.winfo_reqwidth(), content.winfo_reqheight()
        visible = min(height, max(220, win.winfo_screenheight() - 230))
        viewport.configure(width=width, height=visible, scrollregion=(0, 0, width, height))
        viewport.grid(row=0, column=0)
        if height > visible:
            scroll = tk.Scrollbar(win, command=viewport.yview)
            scroll.grid(row=0, column=1, sticky="ns")
            viewport.configure(yscrollcommand=scroll.set)
            win.bind("<MouseWheel>", lambda e: viewport.yview_scroll(-1 if e.delta > 0 else 1, "units"))
        self.info = tk.Label(win, textvariable=self.status, fg=SUBTLE, bg=BG, font=("Segoe UI", 9),
                             anchor="w", justify="left", wraplength=width - 40)
        self.info.grid(row=1, column=0, sticky="ew", padx=20, pady=(9, 0))
        bar = tk.Frame(win, bg=BG)
        bar.grid(row=2, column=0, sticky="ew", padx=18, pady=(8, 16))
        self.button(bar, "Cancel", win.destroy).pack(side="left")
        self.button(bar, "Save changes", self.apply, primary=True).pack(side="right")
        self.message("Preview to hear changes before saving.")
        win.update_idletasks()
        x = max(0, (win.winfo_screenwidth() - win.winfo_reqwidth()) // 2)
        y = max(0, (win.winfo_screenheight() - win.winfo_reqheight()) // 2 - 20)
        win.geometry(f"+{x}+{y}")

    @staticmethod
    def label(parent, text, color=INK, size=11, strong=False):
        return tk.Label(parent, text=text, bg=parent["bg"], fg=color, justify="left", anchor="w",
                        font=("Segoe UI", size, "bold" if strong else "normal"))

    @staticmethod
    def row(parent, top=0):
        line = tk.Frame(parent, bg=parent["bg"])
        line.pack(fill="x", pady=(top, 0))
        return line

    @staticmethod
    def button(parent, text, callback, primary=False):
        return tk.Button(parent, text=text, command=callback, bd=0, relief="flat", padx=11, pady=5,
                         bg=CYAN if primary else FIELD, fg=BG if primary else INK, cursor="hand2",
                         activebackground="#8af5ff", activeforeground=BG, font=("Segoe UI", 10))

    @staticmethod
    def check(parent, text, variable):
        return tk.Checkbutton(parent, text=text, variable=variable, bg=PANEL, fg=INK, selectcolor=FIELD,
                              activebackground=PANEL, activeforeground=CYAN, font=("Segoe UI", 10))

    def message(self, text, error=False):
        self.info.configure(fg=WARN if error else SUBTLE)
        self.status.set(text)

    def refresh(self, *_):
        weight = self.amount.get()
        self.balance.set(f"{100-weight}%  /  {weight}%")
        for key, name in self.names.items():
            clip = self.clips[key]
            name.set(f"{len(clip[0])/clip[1]:.1f} s" if clip else f"up to {voice_clips.LIMITS[key]} s")

    def profile(self):
        names = {name: key for key, name in tray_voice.PACK.items()}
        first, second = names[self.first.get()], names[self.second.get()]
        if first == second:
            self.message("Choose two different voices for the mix.", error=True)
            return None
        return dict(self.app.s, mix_first=first, mix_second=second, mix_percent=self.amount.get())

    def preview_mix(self):
        settings = self.profile()
        if settings is not None:
            tray_voice.configure(settings, tray_voice.MIX)
            self.preview(SAMPLE, settings=settings)

    def preview(self, text, **kwargs):
        if self.app.mouth.preview(text, **kwargs):
            self.message("Playing preview. Your reply settings are unchanged.")
        else:
            self.message("Wait until Astral has finished speaking or taking a request.", error=True)

    def play(self, key):
        if self.clips[key] is not None:
            self.preview(SLOTS[key][1], audio=self.clips[key])
        else:
            self.message("Choose a recording first. Without one, Astral speaks the default phrase.")

    def reset(self, key):
        self.clips[key] = None
        self.changed.add(key)
        self.refresh()
        self.message("Saving will remove this app copy and restore the spoken cue.")

    def choose(self, key):
        path = filedialog.askopenfilename(parent=self.win, title=f"Choose {key} recording",
                                          filetypes=[("Audio", "*.wav *.mp3 *.flac")])
        if not path:
            return
        try:
            self.clips[key] = voice_clips.decode(Path(path), key)
        except (ValueError, OSError, RuntimeError, ImportError) as exc:
            self.message(str(exc), error=True)
            return
        self.changed.add(key)
        self.refresh()
        self.message("Press Play to hear your clip. Save to use it.")

    def apply(self):
        settings = self.profile()
        if settings is None:
            return
        if self.activate.get():
            tray_voice.configure(settings, tray_voice.MIX)
        elif tray_voice.selected(settings) == tray_voice.MIX:
            tray_voice.configure(settings, settings["mix_first"])
        settings["pause_after_wake"] = self.paused.get()
        try:
            for key in self.changed:
                voice_clips.save(self.directory, key, self.clips[key])
            self.save(settings)
        except (OSError, ValueError) as exc:
            self.message(f"Could not save all changes. {exc}", error=True)
            return
        self.app.s.update(settings)
        self.app.mouth.window.close()
        if self.app.icon is not None:
            self.app.icon.update_menu()
        self.win.destroy()
