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

test('focus rounds wait for each start, survive restarts and count only completed work', () => {
  let now = +new Date(2026, 11, 22, 15);
  const clock = () => now;
  const first = createFocus(null, clock);
  first.setGoal(50);
  assert.ok(first.startSeries({ work: 25, rest: 5, total: 2 }));
  assert.equal(first.timer.running, true);
  assert.equal(first.skipRest(), false);
  assert.equal(first.startSeries({ work: 5, rest: 1, total: 3 }), false);
  now += 90 * 60000;
  const afterWork = createFocus(JSON.stringify(first.snapshot()), clock);
  assert.equal(afterWork.goal, 50);
  assert.equal(afterWork.complete(), true);
  assert.equal(afterWork.timer.running, false);
  assert.equal(afterWork.series.phase, 'rest');
  assert.equal(afterWork.timer.minutes, 5);
  assert.equal(afterWork.days().at(-1).minutes, 25);
  now += 600000;
  assert.equal(afterWork.complete(), false);
  afterWork.timer.start();
  now += 60000;
  afterWork.timer.pause();
  const afterPause = createFocus(JSON.stringify(afterWork.snapshot()), clock);
  assert.equal(afterPause.series.phase, 'rest');
  assert.equal(afterPause.timer.remaining, 240000);
  afterPause.timer.start();
  now += 240000;
  assert.ok(afterPause.complete());
  assert.equal(afterPause.days().at(-1).minutes, 25);
  assert.equal(afterPause.series.round, 2);
  assert.equal(afterPause.timer.running, false);
  afterPause.timer.start();
  now += 25 * 60000;
  assert.ok(afterPause.complete());
  assert.equal(afterPause.series, null);
  assert.equal(afterPause.days().at(-1).minutes, 50);
  assert.equal(afterPause.days().at(-1).count, 2);
  assert.equal(afterPause.complete(), false);
  assert.equal(afterPause.canStartSeries, true);
});

test('skip, cancel, storage corruption and invalid settings never manufacture focus time', () => {
  let now = 100000;
  const plan = { work: 1, rest: 4, total: 3 };
  const focus = createFocus(null, () => now);
  for (const change of [{work: 0}, {work: 91}, {rest: 31}, {rest: 1.5}, {total: 9}, {total: 1}])
    assert.equal(focus.startSeries({ ...plan, ...change }), false);
  for (const goal of [1.5, 721, null, -1]) assert.throws(() => focus.setGoal(goal), RangeError);
  focus.timer.start();
  now += 1000;
  focus.timer.pause();
  assert.equal(focus.startSeries(plan), false);
  focus.reset();
  assert.ok(focus.startSeries(plan));
  now += 60000;
  assert.ok(focus.complete());
  const record = focus.snapshot();
  record.series.round = 3;
  record.goal = -1;
  const invalid = createFocus(JSON.stringify(record), () => now);
  assert.equal(invalid.series, null);
  assert.equal(invalid.goal, 0);
  focus.timer.start();
  assert.ok(focus.skipRest());
  assert.equal(focus.series.phase, 'work');
  assert.equal(focus.series.round, 2);
  assert.equal(focus.timer.running, false);
  focus.timer.start();
  now += 5000;
  focus.reset();
  assert.equal(focus.series, null);
  assert.equal(focus.timer.remaining, 60000);
  assert.equal(focus.days().at(-1).minutes, 1);
  assert.equal(parseCommand('Pomodoro').action, 'rounds');
  assert.equal(parseCommand('Astral, focus rounds').action, 'rounds');
});
