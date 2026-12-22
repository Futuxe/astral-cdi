import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createVoiceSession, spokenPhrases } from '../voice.mjs';
import { parseCommand } from '../command-router.mjs';

function setup() {
  const sent = [], timers = [], reviews = [], reports = [];
  const voice = createVoiceSession({
    send: data => sent.push(data),
    update: () => {},
    report: reason => reports.push(reason),
    review: phrase => reviews.push(phrase),
    schedule: fn => timers.push(fn),
    clear: () => {}
  });
  const reply = (status, phrase, id = 1, level = 0) => voice.receive({ type: 'voice', id, status, phrase, level });
  return { voice, sent, timers, reviews, reports, reply };
}

test('Windows and the review panel share one bounded vocabulary with valid routes', () => {
  const host = readFileSync(new URL('../desktop/VoiceSession.cs', import.meta.url), 'utf8');
  const list = host.split('string[] Commands =')[1].split('];')[0];
  assert.deepEqual([...list.matchAll(/"([^"]+)"/g)].map(m => m[1]), spokenPhrases);
  for (const phrase of spokenPhrases) {
    const { voice, reviews, reply } = setup();
    voice.start();
    reply('listening');
    reply('review', phrase);
    assert.deepEqual(reviews, ['Astral ' + phrase]);
    const intent = parseCommand(voice.take());
    assert.ok(intent.ok, phrase);
    assert.ok(!['scanProjects', 'task', 'note'].includes(intent.action));
    assert.equal(voice.take(), undefined);
  }
});

test('native input is opt-in, single-use, and releases the meter before review', () => {
  const { voice, sent, reviews, reply } = setup();
  assert.equal(sent.length, 0);
  voice.start();
  voice.start();
  assert.deepEqual(sent, [{ type: 'begin-voice', id: 1 }]);
  reply('listening');
  reply('level', null, 1, 200);
  assert.equal(voice.level, 1);
  reply('review', 'switch to notes');
  assert.equal(voice.state, 'idle');
  assert.equal(voice.level, 0);
  assert.equal(reviews.length, 1);
  voice.start();
  assert.equal(sent.length, 1);
  reply('review', 'open settings');
  assert.equal(voice.take(), 'switch to notes');
});

test('cancellation and timeouts invalidate replies, including a late signed-off request', () => {
  const { voice, sent, timers, reviews, reply, reports } = setup();
  voice.start();
  voice.cancel();
  reply('listening');
  reply('review', 'open projects');
  assert.equal(voice.take(), undefined);
  voice.start();
  timers[0]();
  assert.equal(voice.state, 'requesting');
  reply('listening', null, 2);
  timers.at(-1)();
  assert.deepEqual(sent.at(-1), { type: 'cancel-voice', id: 2 });
  reply('review', 'open projects', 2);
  assert.deepEqual(reports, ['cancelled', 'timeout']);
  assert.deepEqual(reviews, []);
});

test('denial, missing language support and unexpected replies never offer an action', () => {
  for (const status of ['denied', 'unavailable', 'unrecognized', 'review']) {
    const { voice, reports, reply, reviews } = setup();
    voice.start();
    reply(status, 'open settings');
    assert.equal(voice.state, 'idle');
    assert.equal(reviews.length, 0);
    assert.equal(reports.length, 1);
  }
  const { voice, reply } = setup();
  voice.start();
  reply('listening');
  reply('review', 'scan projects');
  assert.equal(voice.take(), undefined);
});
