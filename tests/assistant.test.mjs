import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, dispatchCommand } from '../command-router.mjs';
import { createReader, localVoices, plainSpeech, preferredVoice } from '../assistant.mjs';

test('local English and Polish commands map to explicit actions', () => {
  for (const [command, action, value] of [
    ['Astral, switch to Studio', 'workspace', 'Studio'], ['przełącz na Focus', 'workspace', 'Focus'],
    ['Use floating layout', 'layout', 'Floating'], ['Astral, PC info', 'status'],
    ['która godzina?', 'time'], ['what day is it?', 'date'], ['start a 25-minute timer', 'duration', 25],
    ['say Hello!', 'reader', 'Hello!'], ['powiedz Dzień dobry', 'reader', 'Dzień dobry']
  ]) {
    const result = parseCommand(command);
    assert.ok(result.ok, command);
    assert.equal(result.action, action);
    assert.equal(result.value, value);
  }
});

test('unsupported, compound and out-of-range actions are rejected', () => {
  for (const text of ['launch app', 'switch to notes and reset timer', '99 min', 'start a 0 minute timer', 'phone status', 'run script']) {
    assert.equal(parseCommand(text).ok, false);
  }
});

test('say only opens a review, and preserves text as data', () => {
  let reviewed;
  const result = dispatchCommand('say timer start', { reader: s => { reviewed = s; }, timer: () => assert.fail() });
  assert.equal(result.ok, true);
  assert.equal(reviewed, 'timer start');
  assert.equal(plainSpeech('**Hello** [Astral](https://example.com) https://example.com'), 'Hello Astral');
  assert.equal(plainSpeech('a'.repeat(800)).length, 600);
});

test('reader refuses missing or online voices and ignores stale callbacks', () => {
  const local = { voiceURI: 'local', lang: 'en', localService: true };
  const jobs = [], states = [];
  const engine = { getVoices: () => [local, { voiceURI: 'network', localService: false }],
    speak(job) { jobs.push(job); }, cancel() {} };
  const reader = createReader(engine, class {}, state => states.push(state));
  assert.deepEqual(localVoices(engine), [local]);
  assert.equal(reader.read('hello', 'network'), false);
  assert.equal(reader.read('   ', 'local'), false);
  assert.equal(createReader(undefined, undefined, () => {}).read('test', 'local'), false);
  assert.equal(jobs.length, 0);
  assert.ok(reader.read('one', 'local'));
  assert.equal(jobs[0].voice, local);
  reader.cancel();
  reader.read('two', 'local');
  jobs[0].onend();
  assert.equal(reader.active, true);
  jobs[1].onerror();
  assert.deepEqual(states, ['speaking', 'stopped', 'speaking', 'failed']);
  assert.equal(reader.active, false);
});

test('reader defaults to English when it arrives and respects manual selection', () => {
  const other = { voiceURI: 'other', lang: 'de-DE' };
  const system = { voiceURI: 'system', lang: 'pl-PL', default: true };
  const english = { voiceURI: 'en', lang: 'en-GB' };
  assert.equal(preferredVoice([]), undefined);
  assert.equal(preferredVoice([other, system]), system);
  assert.equal(preferredVoice([other, system, english]), english);
  assert.equal(preferredVoice([other, system, english], 'other'), other);
  assert.equal(preferredVoice([system, english], 'missing'), english);
});

test('briefing builds a local review draft, omitting notes, links and unrelated tasks', async () => {
  const { briefing } = await import('../assistant.mjs');
  const data = {
    time: new Date(2026, 11, 22, 16, 5), space: 'Focus',
    plan: { count: 2, done: 1, next: 'Review outline https://example.com', snippet: 'Personal notes' },
    timer: { remaining: 90000, running: false, minutes: 25 }, minutesToday: 50
  };
  const draft = briefing(data);
  assert.match(draft, /Good afternoon/);
  assert.match(draft, /1 of 2 tasks complete/);
  assert.match(draft, /Review outline/);
  assert.doesNotMatch(draft, /example|Personal notes/);
  assert.match(draft, /paused with 2 minutes/);
  assert.match(draft, /50 minutes/);
  assert.equal(parseCommand('Astral, give me a briefing').action, 'briefing');
  assert.equal(parseCommand('brief me').action, 'briefing');
});

test('a briefing distinguishes break time from goal progress', async () => {
  const { briefing } = await import('../assistant.mjs');
  const data = {
    time: new Date(2026, 11, 22, 16, 5), space: 'Focus', plan: { count: 0 },
    timer: { remaining: 150000, running: true, minutes: 5 }, minutesToday: 25,
    series: { phase: 'rest', round: 1, total: 4 }, goal: 50
  };
  assert.match(briefing(data), /Break after round 1 of 4/);
  assert.match(briefing(data), /25 minutes to your goal/);
  assert.match(briefing({ ...data, minutesToday: 50 }), /Daily goal reached/);
});
