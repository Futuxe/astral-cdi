export const spaces = ['Focus', 'Studio', 'Rest', 'Notes'];
export const validMinutes = minutes => Number.isInteger(minutes) && minutes >= 1 && minutes <= 90;

export function panelOrder(options) {
  const clock = ['Clock', 'Workspaces'];
  const timer = ['Timer', 'Plan'];
  if (options?.clockBelow === true) clock.reverse();
  if (options?.timerBelow === true) timer.reverse();
  return options?.mirror === true ? [timer, clock] : [clock, timer];
}

function arrangement(data) {
  return {
    mirror: data?.mirror === true,
    clockBelow: data?.clockBelow === true,
    timerBelow: data?.timerBelow === true
  };
}

export function createWorkspace(raw) {
  let saved;
  try { saved = JSON.parse(raw); } catch { /* Start with a clean layout. */ }
  const layouts = new Map(spaces.map(name => [name, saved?.layouts?.[name] === 'Floating' ? 'Floating' : 'Tiled']));
  const panels = new Map(spaces.map(name => [name, arrangement(saved?.panels?.[name])]));
  let current = layouts.has(saved?.name) ? saved.name : spaces[0];
  return {
    snapshot() {
      return { name: current, layouts: Object.fromEntries(layouts), panels: Object.fromEntries(panels) };
    },
    get positions() { return { ...panels.get(current) }; },
    arrange(data) { panels.set(current, arrangement(data)); },
    get name() { return current; },
    get layout() { return layouts.get(current); },
    select(name) {
      if (!layouts.has(name)) throw new RangeError('workspace');
      current = name;
    },
    setLayout(layout) {
      if (!['Tiled', 'Floating'].includes(layout)) throw new RangeError('layout');
      layouts.set(current, layout);
    }
  };
}

// A deadline keeps the timer accurate when the browser throttles background tabs.
export function createTimer(now = Date.now, saved) {
  const valid = validMinutes(saved?.minutes);
  let duration = (valid ? saved.minutes : 25) * 60000;
  let left = valid && Number.isInteger(saved.left) && saved.left >= 0 && saved.left <= duration ? saved.left : duration;
  let deadline = valid && Number.isSafeInteger(saved.deadline) && saved.deadline > 0 &&
    saved.deadline <= now() + duration ? saved.deadline : null;
  return {
    snapshot() { return { minutes: this.minutes, left, deadline }; },
    get minutes() { return duration / 60000; },
    get running() { return deadline !== null; },
    get remaining() { return deadline === null ? left : Math.min(duration, Math.max(0, deadline - now())); },
    start() {
      if (!this.running) deadline = now() + (left || duration);
    },
    pause() {
      left = this.remaining;
      deadline = null;
    },
    reset(minutes = this.minutes) {
      if (!validMinutes(minutes)) throw new RangeError('duration');
      left = duration = minutes * 60000;
      deadline = null;
    },
    finishIfDue() {
      if (!this.running || this.remaining > 0) return false;
      this.pause();
      return true;
    }
  };
}

export function readPreferences(raw, defaultTheme = 'ion') {
  let saved;
  try { saved = JSON.parse(raw); } catch { /* Use defaults if storage is unavailable or invalid. */ }
  return {
    theme: ['ion', 'sakura', 'ember', 'violet'].includes(saved?.theme) ? saved.theme : defaultTheme,
    motion: ['system', 'on', 'off', 'eco'].includes(saved?.motion) ? saved.motion : 'system',
    shortcut: saved?.shortcut !== false
  };
}

export function createMeter(AudioContext) {
  let context, analyser, source, samples, last = 0;
  function close() {
    source?.disconnect();
    analyser?.disconnect();
    context?.close().catch(() => {});
    context = source = analyser = samples = null;
    last = 0;
  }
  return {
    close,
    open(stream) {
      close();
      if (!AudioContext) return false;
      try {
        context = new AudioContext();
        source = context.createMediaStreamSource(stream);
        analyser = context.createAnalyser();
        analyser.fftSize = 512;
        samples = new Float32Array(analyser.fftSize);
        source.connect(analyser);
        // No connection to the speakers and no audio buffer is retained after stop.
        context.resume().catch(() => {});
        return true;
      } catch { close(); return false; }
    },
    level() {
      if (!analyser) return 0;
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      last = Math.max(last * 0.84, Math.min(1, Math.sqrt(energy / samples.length) * 7));
      return last;
    }
  };
}
