import test from 'node:test';
import assert from 'node:assert/strict';
import { readResources, plot, monitor } from '../resources.mjs';

test('system panel only renders bounded, typed Windows samples', () => {
  assert.equal(readResources({type: 'voice'}), null);
  const sample = readResources({ type: 'resources', cpu: 7, ram: 50, totalMiB: 32768, availableMiB: 16384, uptimeSeconds: 100000 });
  assert.deepEqual(sample, { cpu: 7, ram: 50, memory: '16.0 of 32.0 GiB', uptime: '27h 46m' });
  assert.deepEqual(readResources({ type: 'resources', cpu: 180, ram: '11', uptimeSeconds: -1 }),
    {cpu: null, ram: null, memory: 'Unavailable', uptime: 'Unavailable'});
});

test('display retains 30 samples and breaks the graph after a missing reading', () => {
  const values = [];
  for (let i = 0; i < 80; i++) plot(values, i);
  assert.equal(values.length, 30);
  assert.equal(values[0], 50);
  assert.ok(plot(values, 100).endsWith('L87 1'));
  assert.equal(plot(values, null), '');
  assert.equal(plot(values, 0), 'M87 21');
});

test('web preview neither samples nor invents Windows data', () => {
  assert.deepEqual(monitor({ desktop: false })(), []);
});
