import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawCore, drawScale } from '../core.mjs';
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
