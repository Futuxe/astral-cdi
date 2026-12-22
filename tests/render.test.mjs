import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawCore, drawScale, drawTimerTrack, mountCore } from '../core.mjs';
import { readPreferences } from '../dashboard.mjs';

function exercise(theme, level, eco) {
  let balance = 0, points = 0;
  const ops = {
    save() { balance++; },
    restore() { balance--; assert.ok(balance >= 0); },
    createRadialGradient() { return { addColorStop() {} }; },
    fillRect(...args) { assert.ok(args.every(Number.isFinite)); points++; },
    lineTo(x, y) { assert.ok(Number.isFinite(x) && Number.isFinite(y)); },
    beginPath() {}, arc() {}, stroke() {}, moveTo() {}, fill() {}, rotate() {}, fillText() {}, setLineDash() {}
  };
  drawScale(ops, theme);
  drawCore(ops, 7, theme, level, eco);
  assert.equal(balance, 0);
  return points;
}

test('all four themes render the full audio range, with a lower-cost economy mode', () => {
  for (const theme of ['ion', 'sakura', 'violet', 'ember']) {
    assert.equal(readPreferences(JSON.stringify({theme})).theme, theme);
    assert.ok(exercise(theme, 0, false) > 12000);
    assert.ok(exercise(theme, 1, true) < 8000);
  }
  assert.equal(readPreferences('{"motion":"eco"}').motion, 'eco');
});

test('the countdown paints a bounded clockwise arc and changes color by phase', () => {
  const strokes = [];
  const ctx = {
    save() {}, restore() {}, setLineDash() {}, beginPath() {}, fillRect() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    arc(x, y, radius, start, end) { this.turns = (end - start) / (Math.PI * 2); },
    stroke() { strokes.push({ turns: this.turns, color: this.strokeStyle }); }
  };
  drawTimerTrack(ctx, 'ion', null);
  drawTimerTrack(ctx, 'ion', { fraction: Infinity });
  assert.equal(strokes.length, 0);
  const marker = value => {
    drawTimerTrack(ctx, 'ion', value);
    return strokes.at(-1);
  };
  const running = marker({ fraction: 0.25 });
  assert.equal(running.turns, 0.25);
  assert.notEqual(marker({ fraction: 0.25, paused: true }).color, running.color);
  assert.notEqual(marker({ fraction: 0.25, rest: true }).color, running.color);
  assert.equal(marker({ fraction: -1 }).turns, 0);
  assert.equal(marker({ fraction: 9 }).turns, 1);
});

test('hidden and obscured cores suspend animation, compact surfaces limit pixels and Still redraws on ticks', () => {
  let id = 0, draws = 0, resize, visibility;
  const queued = new Map();
  const context = new Proxy({
    drawImage() { draws++; },
    createRadialGradient: () => ({ addColorStop() {} })
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const canvas = { getContext: () => context, clientWidth: 150 };
  const stubs = {
    document: {
      hidden: false, createElement: () => ({ getContext: () => context }),
      addEventListener(name, callback) { if (name === 'visibilitychange') visibility = callback; }
    },
    devicePixelRatio: 3,
    requestAnimationFrame(fn) { queued.set(++id, fn); return id; },
    cancelAnimationFrame(key) { queued.delete(key); },
    IntersectionObserver: class { observe() {} },
    ResizeObserver: class { constructor(cb) { resize = cb; } observe() {} }
  };
  const before = Object.getOwnPropertyDescriptors(globalThis);
  try {
    Object.assign(globalThis, stubs);
    const core = mountCore(canvas, () => 0);
    core.appearance('sakura', true);
    assert.equal(canvas.width, 360);
    assert.equal(queued.size, 1);
    core.covered(true);
    assert.equal(queued.size, 0);
    core.countdown({ fraction: .25 });
    assert.equal(draws, 1);
    core.covered(false);
    assert.equal(queued.size, 1);
    document.hidden = true;
    visibility();
    assert.equal(queued.size, 0);
    document.hidden = false;
    visibility();
    assert.equal(queued.size, 1);
    canvas.clientWidth = 680;
    resize();
    assert.equal(canvas.width, 1080);
    core.appearance('sakura', false, true);
    assert.equal(canvas.width, 540);
    assert.equal(queued.size, 0);
    const previous = draws;
    core.countdown({ fraction: .2 });
    assert.equal(draws, previous + 1);
    assert.equal(queued.size, 0);
  } finally {
    for (const key of Object.keys(stubs)) {
      if (before[key]) Object.defineProperty(globalThis, key, before[key]);
      else delete globalThis[key];
    }
  }
});
