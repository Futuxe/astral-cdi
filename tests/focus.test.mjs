import test from 'node:test';
import assert from 'node:assert/strict';
import { createFocus, dateKey, week } from '../focus.mjs';
import { parseCommand } from '../command-router.mjs';

test('running and paused timers resume without counting time spent paused', () => {
  let now = new Date(2026, 11, 22, 21).getTime();
  const clock = () => now;
  const first = createFocus(null, clock);
  first.timer.reset(17);
  first.timer.start();
  now += 90000;
  const next = createFocus(JSON.stringify(first.snapshot()), clock);
  assert.equal(next.timer.running, true);
  assert.equal(next.timer.remaining, 930000);
  next.timer.pause();
  now += 3600000;
  const last = createFocus(JSON.stringify(next.snapshot()), clock);
  assert.equal(last.timer.running, false);
  assert.equal(last.timer.remaining, 930000);
  last.timer.start();
  now += 930000;
  assert.equal(last.complete(), true);
  assert.deepEqual(last.snapshot().history['2026-12-22'], { minutes: 17, count: 1 });
});

test('overdue completion credits the intended local day exactly once after a restart', () => {
  let now = new Date(2026, 11, 31, 23, 45).getTime();
  const clock = () => now;
  const session = createFocus(null, clock);
  session.timer.reset(5);
  session.timer.start();
  now += 45 * 60 * 1000;
  const restored = createFocus(JSON.stringify(session.snapshot()), clock);
  assert.ok(restored.complete());
  assert.equal(restored.complete(), false);
  assert.equal(restored.days().at(-2).minutes, 5);
  assert.equal(restored.days().at(-1).minutes, 0);
  const reopened = createFocus(JSON.stringify(restored.snapshot()), clock);
  assert.equal(reopened.complete(), false);
  assert.equal(reopened.days().at(-2).count, 1);
  now += 7 * 86400000;
  assert.deepEqual(reopened.snapshot().history, {});
});

test('calendar boundaries preserve a week and reject corrupt saved values', () => {
  const local = new Date(2024, 2, 1, 0, 0, 1);
  assert.equal(dateKey(local), '2024-03-01');
  assert.equal(week(+local, {}).at(-2).date, '2024-02-29');
  const focus = createFocus(JSON.stringify({
    timer: { minutes: 91, left: -7, deadline: 500 },
    history: { '2024-03-01': {minutes: 999999, count: -1}, poison: true }
  }), () => +local);
  assert.equal(focus.timer.minutes, 25);
  assert.equal(focus.timer.running, false);
  assert.deepEqual(focus.snapshot().history, {});
  const bad = createFocus('{"timer":{"minutes":8,"deadline":9999999999999,"left":489000}}');
  assert.equal(bad.timer.running, false);
  assert.equal(bad.timer.remaining, 480000);
});

test('custom durations are whole minutes in the 1–90 range for both UI and palette', () => {
  const focus = createFocus('bad');
  for (const n of [1, 9, 10, 42, 89, 90]) {
    const intent = parseCommand('Start a ' + n + '-minute timer');
    assert.equal(intent.value, n);
    focus.timer.reset(n);
    assert.equal(focus.timer.minutes, n);
  }
  for (const n of [0, -1, 1.5, 91, Infinity]) {
    assert.equal(parseCommand(n + ' min').ok, false);
    assert.throws(() => focus.timer.reset(n));
  }
  assert.equal(parseCommand('focus view').action, 'quiet');
  assert.equal(parseCommand('custom timer').action, 'history');
});

test('resetting halfway through a session gives no credit', () => {
  let now = 100000;
  const focus = createFocus(null, () => now);
  focus.timer.start();
  now += 300000;
  focus.timer.reset();
  now += 3000000;
  assert.equal(focus.complete(), false);
  assert.deepEqual(focus.snapshot().history, {});
});
