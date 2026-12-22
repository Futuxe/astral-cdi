import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudio, scenes, texture } from '../sound.mjs';
import { parseCommand } from '../command-router.mjs';

test('generated stereo sounds have bounded peaks, small DC offset and repeatable samples', () => {
  for (const scene of scenes) {
    const first = texture(scene, 0), second = texture(scene, 1);
    assert.equal(first.length, 192000);
    assert.notDeepEqual(first, second);
    assert.deepEqual(first, texture(scene, 0));
    let offset = 0, power = 0;
    for (const sample of first) {
      assert.ok(Math.abs(sample) < .96);
      offset += sample;
      power += sample * sample;
    }
    assert.ok(Math.abs(offset / first.length) < .01);
    assert.ok(power / first.length > .001);
  }
  assert.throws(() => texture('unavailable', 0));
});

function setup(delayed = false) {
  const events = [], gains = [];
  let proceed;
  class Context {
    currentTime = 0;
    constructor() { events.push('created'); }
    resume() { return delayed ? new Promise(resolve => { proceed = resolve; }) : Promise.resolve(); }
    async close() { events.push('closed'); }
    createGain() {
      const gain = {
        setTargetAtTime(v) { this.value = v; },
        setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}
      };
      gains.push(gain);
      return {gain, connect() {}, disconnect() {}};
    }
    createBuffer() { return {copyToChannel() {}}; }
    createBufferSource() {
      return {connect() {}, start() {events.push('play');}, stop() {events.push('stop');}};
    }
    createOscillator() {
      return {frequency:{}, connect() {}, start() {events.push('tone');}, stop() {}};
    }
  }
  return { audio:createAudio(Context), events, gains, resume: () => proceed() };
}

test('audio is opt-in, mutes during speech and can be stopped and released', async () => {
  const { audio, events, gains } = setup();
  assert.equal(events.length, 0);
  await audio.play('Surf');
  assert.equal(audio.scene, 'Surf');
  audio.setVolume(2);
  assert.equal(gains[0].value, .65);
  audio.duck(true);
  await audio.chime();
  assert.equal(gains[0].value, 0);
  assert.deepEqual(events, ['created', 'play']);
  audio.duck(false);
  assert.equal(gains[0].value, .65);
  await audio.chime();
  await audio.play('Rain');
  audio.close();
  assert.deepEqual(events, ['created', 'play', 'tone', 'tone', 'stop', 'play', 'stop', 'closed']);
});

test('a late audio context does not play after cancellation', async () => {
  const { audio, events, resume } = setup(true);
  const started = audio.play('Brown noise');
  audio.stop();
  resume();
  assert.equal(await started, false);
  assert.deepEqual(events, ['created']);
  await assert.rejects(createAudio(undefined).play('Rain'));
  await assert.rejects(audio.play('bad'));
});

test('sound commands only open the controls or stop playback', () => {
  assert.equal(parseCommand('Astral, focus sounds').action, 'sound');
  assert.equal(parseCommand('stop sound').action, 'stopSound');
  assert.equal(parseCommand('start sound').ok, false);
});
