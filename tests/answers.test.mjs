import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, convert, answerFor, zoneFor, findZones } from '../answers.mjs';
import { savedClocks } from '../clock-panel.mjs';
import { parseCommand, dispatchCommand } from '../command-router.mjs';

test('calculator respects grouping, order, signed powers and percentage fractions', () => {
  for (const [expression, expected] of [
    ['2 + 3 × 4', '14'], ['−2^2', '-4'], ['(-2)^2', '4'], ['2^-2', '0.25'],
    ['2^3^2', '512'], ['.1 + .2', '0.3'], ['(2+3) ÷ 4', '1.25'],
    ['20% * 180', '36'], ['1e3 / 2', '500'], ['0 * -1', '0']
  ]) assert.equal(calculate(expression), expected, expression);
});

test('bad calculations produce guidance and never execute any handlers', () => {
  let calls = 0;
  for (const text of ['= (1 + 2', '=Infinity', '= abc(3)', '=1/0', '=2 2', '= 1e500',
      '= 1 / 2^1024', '= (-1)^.5', '12+3)', '1 kg to cm', '-273.2 °C to K']) {
    const reply = dispatchCommand(text, { answer: () => calls++ });
    assert.equal(reply.error, 'invalid_answer', text);
    assert.ok(reply.message);
  }
  assert.equal(calls, 0);
  assert.throws(() => calculate('1'.repeat(81)), RangeError);
  assert.equal(answerFor('help'), null);
  assert.equal(answerFor('time in nowhere').error.includes('city'), true);
});

test('conversions cover binary and decimal storage, temperature, distance, mass, speed and time', () => {
  for (const [query, expected] of [
    ['8 GiB to MiB', '8,192 MiB'], ['8 GB to MB', '8,000 MB'], ['32 f in c', '0 °C'],
    ['-40 °C in °F', '-40 °F'], ['0 K to C', '-273.15 °C'], ['5 feet to cm', '152.4 cm'],
    ['1 lb to g', '453.59237 g'], ['72 km/h to m/s', '20 m/s'], ['2 hours in min', '120 min']
  ]) assert.equal(convert(query), expected, query);
  assert.equal(convert('3 pa to cm'), null);
  assert.equal(parseCommand('25 min').action, 'duration');
  assert.equal(parseCommand('99 min').ok, false);
  assert.equal(parseCommand('remind me in 5 minutes to calculate 2+3').action, 'reminders');
  assert.equal(parseCommand('Astral, 4+5').value.result, '9');
});

test('world clock commands handle dates across midnight and daylight saving time', () => {
  const winter = new Date('2026-01-01T22:30:00Z');
  const summer = new Date('2026-07-01T22:30:00Z');
  assert.match(answerFor('Time in New York?', summer).result, /18:30/);
  assert.match(answerFor('time in America/New_York', winter).result, /17:30/);
  assert.match(answerFor('What time is it in Tokyo?', summer).result, /2 Jul.*07:30/);
  assert.equal(parseCommand('Astral, time in London').value.zone, 'Europe/London');
  assert.equal(parseCommand('world clocks').action, 'clocks');
  assert.equal(zoneFor('new york'), 'America/New_York');
  assert.ok(findZones('warsaw').includes('Europe/Warsaw'));
  assert.ok(findZones('Europe').length <= 8);
});

test('clock recovery filters unsupported inputs, deduplicates, caps at six and preserves an empty list', () => {
  assert.deepEqual(savedClocks('[]'), []);
  assert.equal(savedClocks('{bad').length, 4);
  const input = [12, {}, null, 'UTC', 'utc', 'Bad/City', 'Asia/Tokyo', 'Europe/London', 'America/New_York',
    'Europe/Warsaw', 'Europe/Berlin', 'America/Los_Angeles'];
  assert.deepEqual(savedClocks(JSON.stringify(input)), [
    'UTC', 'Asia/Tokyo', 'Europe/London', 'America/New_York', 'Europe/Warsaw', 'Europe/Berlin'
  ]);
});
