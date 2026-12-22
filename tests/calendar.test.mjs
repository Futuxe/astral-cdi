import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftMonth, monthDays, draftTime, eventsOn } from '../calendar.mjs';
import { dateKey } from '../focus.mjs';
import { reminderDraft, createAgenda, inputTime, dueAt } from '../reminders.mjs';
import { parseCommand } from '../command-router.mjs';

test('Monday-first calendar includes all days and clamps navigation to leap month lengths', () => {
  const leap = shiftMonth(new Date(2024, 0, 31), 1);
  assert.equal(dateKey(leap), '2024-02-29');
  assert.equal(dateKey(shiftMonth(new Date(2025, 0, 31), 1)), '2025-02-28');
  assert.equal(dateKey(shiftMonth(new Date(2026, 0, 1), -1)), '2025-12-01');
  for (let month = 0; month < 12; month++) {
    const days = monthDays(new Date(2024, month, 5));
    assert.equal(days[0].getDay(), 1);
    assert.equal(days.at(-1).getDay(), 0);
    assert.equal(days.length % 7, 0);
    assert.equal(new Set(days.map(dateKey)).size, days.length);
    assert.equal(days.filter(d => d.getMonth() === month).length, new Date(2024, month + 1, 0).getDate());
  }
  assert.equal(parseCommand('open calendar').action, 'calendar');
});

test('calendar drafts prefer 09:00 and never silently roll over to a different day', () => {
  const late = new Date(2026, 11, 31, 23, 58, 12);
  assert.equal(inputTime(draftTime(late, +late)), '2026-12-31T23:59');
  assert.equal(draftTime(late, +late + 60000), null);
  assert.equal(draftTime(new Date(2026, 11, 30), +late), null);
  assert.equal(inputTime(draftTime(new Date(2027, 0, 1), +late)), '2027-01-01T09:00');
});

test('compound delays support hours plus minutes, require text and reject out-of-range values', () => {
  const now = +new Date(2026, 11, 31, 23, 58, 12);
  for (const delay of ['1 hour 5 minutes', '1 hour and 5 min']) {
    const draft = reminderDraft('remind me in ' + delay + ' to Save the plan', now);
    assert.equal(draft.when, now + 65 * 60000);
    assert.equal(draft.text, 'Save the plan');
  }
  for (const delay of ['1 hour 60 minutes to go', '5 minutes 12 minutes to go', '168 hours 1 min to go',
    '1 hour 5 minutes', '1 hour and 5 minutes', '1 hour and 5 minutes to']) {
    assert.equal(reminderDraft('remind me in ' + delay, now), null, delay);
  }
  assert.equal(reminderDraft('remind me every year at 08:00 to go', now), null);
});

test('a weekday series skips the weekend, snoozes and resumes at its original time', () => {
  let now = +new Date(2027, 0, 1, 18);
  const agenda = createAgenda('[]', () => now);
  const draft = reminderDraft('remind me every weekday at 07:15 to Check email', now);
  assert.equal(inputTime(draft.when), '2027-01-04T07:15');
  assert.equal(draft.repeat, 'weekdays');
  assert.equal(agenda.save({ ...draft, when: +new Date(2027, 0, 2, 10) }), false);
  assert.ok(agenda.save(draft));
  assert.equal(agenda.save({ ...draft, repeat: 'hourly' }), false);
  now = +new Date(2027, 0, 8, 7, 15);
  const [{ id }] = agenda.due();
  assert.ok(agenda.snooze(id));
  now += 300000;
  assert.ok(agenda.complete(id));
  assert.equal(inputTime(dueAt(agenda.list()[0])), '2027-01-11T07:15');
  assert.equal(eventsOn(agenda.list(), new Date(2027, 0, 16), now).length, 0);
  assert.equal(eventsOn(agenda.list(), new Date(2027, 0, 12), now)[0].projected, true);
});

test('weekly reminders keep their day, combine with legacy daily reminders, and avoid duplicate overdue events', () => {
  let now = +new Date(2027, 0, 1, 6);
  const old = [{ text: 'Old reminder', when: +new Date(2027, 0, 1, 9), daily: true }];
  const agenda = createAgenda(JSON.stringify(old), () => now);
  const draft = reminderDraft('remind me every Friday at 08:00 to Review', now);
  assert.equal(draft.repeat, 'weekly');
  assert.ok(agenda.save(draft));
  assert.equal(agenda.list()[1].repeat, 'daily');
  const friday = new Date(2027, 0, 8);
  assert.deepEqual(eventsOn(agenda.list(), friday, now).map(event => event.text), ['Review', 'Old reminder']);
  assert.equal(eventsOn(agenda.list(), new Date(2027, 0, 9), now).length, 1);
  now = +new Date(2027, 0, 12);
  assert.equal(eventsOn(agenda.list(), friday, now).length, 0);
  assert.equal(eventsOn(agenda.list(), new Date(2027, 0, 1), now).length, 2);
  assert.ok(agenda.complete(agenda.due()[0].id));
  const resumed = createAgenda(JSON.stringify(agenda.list()), () => now);
  assert.equal(inputTime(resumed.list()[1].when), '2027-01-15T08:00');
});

test('a skipped hour is adjusted once and the next day returns to the requested wall time', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    let now = +new Date(2026, 2, 7, 1);
    const agenda = createAgenda(null, () => now);
    assert.ok(agenda.save(reminderDraft('remind me daily at 02:30 to review', now)));
    now = +new Date(2026, 2, 7, 4);
    assert.ok(agenda.complete(agenda.due()[0].id));
    assert.equal(inputTime(agenda.list()[0].when), '2026-03-08T03:30');
    now = +new Date(2026, 2, 8, 4);
    const restored = createAgenda(JSON.stringify(agenda.list()), () => now);
    assert.ok(restored.complete(restored.due()[0].id));
    assert.equal(inputTime(restored.list()[0].when), '2026-03-09T02:30');
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
