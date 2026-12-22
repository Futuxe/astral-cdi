export const scenes = ['Rain', 'Surf', 'Drift', 'Brown noise'];
const rate = 24000;
const seconds = 8;
const tau = Math.PI * 2;

// Deterministic stereo textures. Crossfade the noise tail into the start of
// the loop. The pad uses integer cycles so its phase matches at both ends.
export function texture(scene, channel) {
  if (!scenes.includes(scene)) throw new RangeError('scene');
  let seed = channel ? 924331 : 21991;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };
  const n = rate * seconds, overlap = rate / 4;
  const samples = new Float32Array(n + overlap);
  let low = 0, mid = 0, drop = 0, pitch = 0, phase = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate, angle = tau * i / n;
    const random = noise();
    low = .985 * low + .015 * random;
    mid += .32 * (random - mid);
    let sample;
    if (scene === 'Drift') {
      const sway = .33 * Math.sin(angle + channel);
      sample = .18 * Math.sin(110 * t * tau + sway) + .11 * Math.sin(165 * t * tau - sway) +
        .07 * Math.sin(220 * t * tau + 2 * sway) + .055 * Math.sin(277.25 * t * tau + channel);
      sample *= .68 + .2 * Math.sin(angle * 2 + channel * .4);
    } else if (scene === 'Rain') {
      if (noise() > .998) {
        pitch = (1500 + noise() * 800) * tau / rate;
        drop = .025 + noise() * .02;
      }
      phase += pitch;
      drop *= .994;
      sample = .13 * mid + .075 * (random - mid) + .5 * low + Math.sin(phase) * drop;
    } else if (scene === 'Surf') {
      const swell = .5 + .5 * Math.sin(angle + .35 * Math.sin(2 * angle) + channel * .15);
      sample = (low * 1.65 + mid * (.035 + .11 * swell)) * (.3 + .7 * swell);
    } else sample = low * 1.65;
    samples[i] = Math.max(-.95, Math.min(.95, sample));
  }
  for (let i = 0; i < overlap; i++) {
    const mix = .5 - .5 * Math.cos(Math.PI * i / overlap);
    samples[i] = samples[n+i] * (1 - mix) + samples[i] * mix;
  }
  return samples.subarray(0, n);
}

export function createAudio(Context) {
  let context, output, current, generation = 0;
  let volume = .25, ducked = false;
  function adjust() {
    if (!output) return;
    output.gain.setTargetAtTime(ducked ? 0 : volume, context.currentTime, .035);
  }
  async function ready() {
    if (!Context) throw new Error('Audio unavailable');
    if (!context || context.state === 'closed') {
      context = new Context();
      output = context.createGain();
      output.gain.value = ducked ? 0 : volume;
      output.connect(context.destination);
    }
    await context.resume();
    return context;
  }
  function stop() {
    generation++;
    const active = current;
    current = null;
    if (!active) return;
    active.gain.gain.setTargetAtTime(0, context.currentTime, .04);
    active.source.stop(context.currentTime + .25);
  }
  return {
    stop,
    get scene() { return current?.name; },
    setVolume(value) {
      if (!Number.isFinite(value)) return;
      volume = Math.min(.65, Math.max(0, value));
      adjust();
    },
    duck(value) { ducked = value; adjust(); },
    async play(name) {
      if (!scenes.includes(name)) throw new RangeError('scene');
      stop();
      const request = generation;
      const ctx = await ready();
      if (generation !== request || !ctx) return false;
      const sample = ctx.createBuffer(2, seconds * rate, rate);
      for (let ch = 0; ch < 2; ch++) sample.copyToChannel(texture(name, ch), ch);
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(1, ctx.currentTime, .15);
      source.buffer = sample;
      source.loop = true;
      source.connect(gain);
      gain.connect(output);
      source.onended = () => { source.disconnect(); gain.disconnect(); };
      source.start();
      current = { name, source, gain };
      return true;
    },
    async chime() {
      if (ducked) return;
      const ctx = await ready();
      if (!ctx || ducked) return;
      for (const [freq, delay] of [[523.25, 0], [783.99, .14]]) {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        const t = ctx.currentTime + delay;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(.32, t + .025);
        gain.gain.exponentialRampToValueAtTime(.0001, t + .9);
        osc.connect(gain);
        gain.connect(output);
        osc.onended = () => { osc.disconnect(); gain.disconnect(); };
        osc.start(t);
        osc.stop(t + 1);
      }
    },
    close() {
      stop();
      if (context) context.close().catch(() => {});
      context = output = null;
    }
  };
}

export function mountSound({ $, log, openPanel, storage }) {
  const audio = createAudio(window.AudioContext);
  const scene = $('#sound-scene');
  const volume = $('#sound-volume');
  const toggle = $('#sound-toggle');
  const cues = $('#sound-cues');
  const status = $('#sound-status');
  const follows = $('#sound-finish');
  let busy = false;
  try {
    const saved = JSON.parse(storage.load('sound'));
    if (scenes.includes(saved?.scene)) scene.value = saved.scene;
    if (Number.isInteger(saved?.volume) && saved.volume >= 0 && saved.volume <= 65) volume.value = saved.volume;
    follows.checked = saved?.finish !== false;
  } catch { /* Leave defaults in place. */ }
  function render() {
    const active = Boolean(audio.scene);
    $('#sound-open').setAttribute('aria-pressed', String(active));
    $('#sound-open').title = active ? audio.scene + ' · Focus sounds' : 'Focus sounds';
    $('#volume-output').textContent = volume.value + '%';
    toggle.textContent = busy ? 'Cancel' : active ? 'Stop sound' : 'Play sound';
    status.textContent = busy ? 'Preparing sound…' : active ? 'Playing ' + audio.scene : 'Sound off';
  }
  function save() {
    storage.save('sound', { scene: scene.value, volume: Number(volume.value), finish: follows.checked });
  }
  function stop() {
    if (!busy && !audio.scene) return;
    audio.stop();
    busy = false;
    render();
    log('Focus sound stopped');
  }
  async function play() {
    busy = true;
    render();
    try {
      if (!await audio.play(scene.value)) return;
      busy = false;
      render();
      log('Playing ' + scene.value);
    } catch {
      busy = false;
      render();
      status.textContent = 'Audio unavailable. Check your output device.';
    }
  }
  function chime() {
    if (!cues.checked) return;
    audio.chime().catch(() => {
      cues.checked = false;
      status.textContent = 'Chime unavailable on this device.';
    });
  }
  function adjust() {
    audio.setVolume(Number(volume.value) / 100);
    $('#volume-output').textContent = volume.value + '%';
  }
  toggle.addEventListener('click', () => busy || audio.scene ? stop() : play());
  cues.addEventListener('change', chime);
  volume.addEventListener('input', adjust);
  volume.addEventListener('change', save);
  follows.addEventListener('change', save);
  scene.addEventListener('change', () => {
    save();
    if (audio.scene || busy) play();
  });
  window.addEventListener('pagehide', () => { audio.close(); busy = false; cues.checked = false; render(); });
  adjust();
  render();
  return {
    open: () => openPanel('sound'),
    duck: audio.duck,
    stop, chime,
    onComplete() {
      if (follows.checked) stop();
      chime();
    }
  };
}
