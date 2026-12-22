import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchCommand, parseCommand } from '../command-router.mjs';

test('routes only allowlisted workspace, layout, and project scan commands', () => {
  assert.deepEqual(parseCommand('  WORKSPACE   studio '), { ok: true, action: 'workspace', value: 'Studio' });
  assert.deepEqual(parseCommand('layout floating'), { ok: true, action: 'layout', value: 'Floating' });
  assert.deepEqual(parseCommand('open dashboard'), { ok: true, action: 'dashboard' });
  assert.deepEqual(parseCommand('scan projects'), { ok: true, action: 'scanProjects' });
});
test('project scan dispatches only the local folder-picker action', () => {
  let calls = 0;
  const result = dispatchCommand('scan projects', { scanProjects: () => calls++ });
  assert.equal(result.ok, true);
  assert.equal(calls, 1);
});
test('rejects unknown text and oversized input without calling a handler', () => {
  let calls = 0;
  const handlers = { dashboard: () => calls++ };
  assert.equal(dispatchCommand('run calc', handlers).error, 'not_allowlisted');
  assert.equal(dispatchCommand('scan c drive', handlers).error, 'not_allowlisted');
  assert.equal(dispatchCommand('x'.repeat(81), handlers).error, 'invalid_input');
  assert.equal(calls, 0);
});
test('dispatches validated arguments to the matching handler', () => {
  const calls = [];
  const result = dispatchCommand('workspace Notes', { workspace: (name) => calls.push(name) });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ['Notes']);
});
test('reports missing or failing handlers as errors', () => {
  assert.equal(dispatchCommand('layout tiled', {}).error, 'handler_unavailable');
  assert.equal(dispatchCommand('open dashboard', { dashboard: () => { throw new Error('failure'); } }).error, 'handler_failed');
});
