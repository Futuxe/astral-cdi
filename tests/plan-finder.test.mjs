import test from 'node:test';
import assert from 'node:assert/strict';
import { searchPlans } from '../plan-finder.mjs';
import { parseCommand } from '../command-router.mjs';

const plans = [
  { name: 'Focus', tasks: [{ text: 'Write the release notes', done: true }], note: 'Build 3' },
  { name: 'Studio', tasks: [{ text: 'Release the demo', done: false }], note: 'Final\nrelease notes' }
];

test('find routes only to search and preserves the original query', () => {
  assert.deepEqual(parseCommand('Astral, find My Release'), {ok: true, action: 'find', value: 'My Release'});
  assert.equal(parseCommand('find open calculator').action, 'find');
  assert.equal(parseCommand('search plans').action, 'find');
  assert.equal(parseCommand('find ' + 'x'.repeat(80)).ok, false);
});

test('plan search prioritizes open tasks, combines terms, filters results and leaves originals untouched', () => {
  const snapshot = structuredClone(plans);
  assert.deepEqual(searchPlans(plans, 'RELEASE').map(m => m.kind), ['open', 'note', 'done']);
  assert.deepEqual(searchPlans(plans, 'notes ReLease').map(m => m.kind), ['note', 'done']);
  assert.equal(searchPlans(plans, '', 'all', 'Studio').length, 2);
  assert.equal(searchPlans(plans, '', 'open', 'Focus').length, 0);
  assert.equal(searchPlans(plans, 'demo', 'open')[0].index, 0);
  assert.equal(searchPlans(plans, '.*').length, 0);
  assert.deepEqual(plans, snapshot);
});

test('long notes yield compact snippets while the selection locates the original text', () => {
  const note = 'a'.repeat(1700) + '\n🎤 Vocal mix' + 'b'.repeat(1400);
  const [hit] = searchPlans([{ name: 'Studio', tasks: [], note }], 'vocal');
  assert.ok(hit.label.length <= 142);
  assert.equal(note.slice(hit.start, hit.end), 'Vocal');
  assert.match(hit.label, /Vocal mix/);
});
