import test from 'node:test';
import assert from 'node:assert/strict';
import { createMeter, createTimer, createWorkspace, readPreferences } from '../dashboard.mjs';
import { dispatchCommand } from '../command-router.mjs';
import { createPushToTalk } from '../ptt.mjs';

test('workspace layouts are independent and reject unknown selections', () => {
  const view = createWorkspace();
  view.setLayout('Floating');
  view.select('Studio');
  assert.equal(view.layout, 'Tiled');
  view.select('Focus');
  assert.equal(view.layout, 'Floating');
  assert.throws(() => view.setLayout('Maximize'));
  assert.throws(() => view.select('Desktop'));
});

test('timer resumes from the remaining duration and completes once after a long gap', () => {
  let now = 1000;
  const timer = createTimer(() => now);
  timer.reset(5);
  timer.start();
  now += 90000;
  timer.start();
  timer.pause();
  now += 500000;
  assert.equal(timer.remaining, 210000);
  timer.start();
  now += 210001;
  assert.equal(timer.finishIfDue(), true);
  assert.equal(timer.finishIfDue(), false);
  assert.equal(timer.remaining, 0);
  timer.start();
  assert.equal(timer.remaining, 300000);
  timer.reset(50);
  assert.equal(timer.running, false);
  assert.equal(timer.remaining, 3000000);
  assert.throws(() => timer.reset(-1));
});

test('only approved panels and timer actions dispatch', () => {
  const calls = [];
  const handlers = { timer: value => calls.push(value), projects: () => calls.push('projects') };
  for (const command of ['timer start', 'timer pause', 'timer reset', 'open projects']) {
    assert.ok(dispatchCommand(command, handlers).ok);
  }
  for (const command of ['timer 4', 'timer reset extra', 'open mic', 'open projects/']) {
    assert.equal(dispatchCommand(command, handlers).ok, false);
  }
  assert.deepEqual(calls, ['start', 'pause', 'reset', 'projects']);
});

test('validates stored preferences and respects a chosen theme', () => {
  assert.deepEqual(readPreferences('{', 'sakura'), { theme: 'sakura', motion: 'system', shortcut: true });
  assert.deepEqual(readPreferences('{"motion":"bad","theme":"bad","shortcut":false}'),
    { theme: 'ion', motion: 'system', shortcut: false });
  assert.equal(readPreferences('{"theme":"ion"}', 'sakura').theme, 'ion');
});

test('audio meter starts on demand, clamps levels and releases all nodes on stop', () => {
  let created = 0, closed = 0, disconnected = 0;
  class Context {
    constructor() { created++; }
    createMediaStreamSource(stream) {
      assert.equal(stream, 'local');
      return { connect(node) { assert.equal(node.fftSize, 512); }, disconnect() { disconnected++; } };
    }
    createAnalyser() {
      return { getFloatTimeDomainData(array) { array.fill(0.5); }, disconnect() { disconnected++; } };
    }
    async resume() {}
    async close() { closed++; }
  }
  const meter = createMeter(Context);
  assert.equal(created, 0);
  assert.equal(meter.level(), 0);
  meter.open('local');
  assert.equal(meter.level(), 1);
  meter.close();
  assert.equal(disconnected, 2);
  assert.equal(closed, 1);
  assert.equal(meter.level(), 0);
  const unsupported = createMeter(undefined);
  unsupported.open('local');
  assert.equal(unsupported.level(), 0);
});

test('losing an input cancels capture, closes the stream and ignores stale events', async () => {
  const ended = [], events = [], errors = [];
  let stopped = 0;
  const stream = { getTracks: () => [{
    stop() { stopped++; },
    addEventListener(name, callback) { if (name === 'ended') ended.push(callback); }
  }] };
  const mic = createPushToTalk({
    mediaDevices: { getUserMedia: async () => stream },
    Recorder: class { start() {} },
    onState: (name, active) => events.push([name, active]),
    onComplete: () => assert.fail('Unexpected completion'),
    onError: error => errors.push(error.message)
  });
  await mic.start();
  ended[0]();
  assert.deepEqual(events, [['requesting', null], ['listening', stream], ['idle', null]]);
  assert.deepEqual(errors, ['input_ended']);
  assert.equal(stopped, 1);
  await mic.start();
  ended[0]();
  assert.equal(mic.state, 'listening');
  mic.stop(true);
});

test('a failed recorder stop still releases the microphone', async () => {
  let closed = false, failed = false;
  const mic = createPushToTalk({
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() { closed = true; } }] }) },
    Recorder: class { start() { this.state = 'recording'; } stop() { throw new Error('device'); } },
    onError: () => { failed = true; },
    onComplete: () => assert.fail('Unexpected completion')
  });
  await mic.start();
  mic.stop();
  assert.equal(mic.state, 'idle');
  assert.ok(closed && failed);
});
