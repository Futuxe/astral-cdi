import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgenda, dueAt, inputTime, maxReminders, reminderDraft } from '../reminders.mjs';
import { parseCommand } from '../command-router.mjs';

const start = new Date(2026, 11, 31, 23, 55, 14).getTime();

test('delay and wall-clock commands create review drafts with original capitalization', () => {
  const relative = reminderDraft('Astral, remind me in 15 minutes to Check the PC', start);
  assert.equal(inputTime(relative.when), '2027-01-01T00:10:14');
  assert.equal(relative.text, 'Check the PC');
  assert.equal(reminderDraft('remind me in 1 hour to call', start).when, start + 3600000);
  assert.equal(inputTime(reminderDraft('remind me at 23:56 to save', start).when), '2026-12-31T23:56');
  assert.equal(inputTime(reminderDraft('remind me at 12:00 to go', start).when), '2027-01-01T12:00');
  const tomorrow = reminderDraft('remind me tomorrow at 23:58 to leave', start);
  assert.equal(inputTime(tomorrow.when), '2027-01-01T23:58');
  assert.equal(parseCommand('open reminders').action, 'reminders');
  assert.equal(parseCommand('remind me daily at 08:15 to go').value.daily, true);
});

test('invalid times, compound units, and empty prompts are rejected', () => {
  for (const phrase of ['remind me in 0 minutes to go', 'remind me in 1 hour 5 minutes',
    'remind me at 02:62 to sleep', 'remind me at 26:01 to go', 'remind me at 11:00',
    'remind me in 169 hours to go', 'remind me in -10 minutes test']) {
    assert.equal(reminderDraft(phrase, start), null, phrase);
  }
});

test('snooze, undo, edit and cancellation cannot execute reminder text', () => {
  let now = start;
  const agenda = createAgenda('[]', () => now);
  const event = { text: 'open calculator', when: now + 60000 };
  assert.ok(agenda.save(event));
  const {id} = agenda.list()[0];
  assert.equal(agenda.snooze(id), false);
  assert.equal(agenda.complete(id), false);
  now += 60000;
  assert.equal(agenda.due().length, 1);
  assert.ok(agenda.snooze(id));
  assert.equal(dueAt(agenda.list()[0]), now + 5 * 60000);
  assert.equal(agenda.due().length, 0);
  assert.ok(agenda.undo());
  assert.equal(agenda.due().length, 1);
  assert.ok(agenda.complete(id));
  assert.deepEqual(agenda.list(), []);
  assert.ok(agenda.undo());
  assert.equal(agenda.undo(), false);
  assert.equal(agenda.save(event, id), false);
  assert.ok(agenda.save({text:'Edited', when:now + 100000}, id));
  assert.equal(agenda.list()[0].text, 'Edited');
  assert.ok(agenda.remove(id));
  assert.equal(agenda.remove(id), false);
  assert.ok(agenda.undo());
  assert.equal(agenda.list()[0].text, 'Edited');
});

test('missed daily items are coalesced and snooze does not move the recurring time', () => {
  let now = start;
  const agenda = createAgenda(null, () => now);
  assert.ok(agenda.save(reminderDraft('remind me daily at 08:30 to review', now)));
  now = new Date(2027, 0, 4, 9, 0).getTime();
  const resumed = createAgenda(JSON.stringify(agenda.list()), () => now);
  assert.equal(resumed.due().length, 1);
  const {id} = resumed.due()[0];
  resumed.snooze(id);
  now += 300000;
  assert.ok(resumed.complete(id));
  assert.equal(inputTime(dueAt(resumed.list()[0])), '2027-01-05T08:30');
  assert.equal(resumed.due().length, 0);
});

test('corrupt local records, oversized text and non-finite times cannot fill the queue', () => {
  const agenda = createAgenda('{', () => start);
  assert.equal(agenda.save({text:'x',when:Infinity}), false);
  assert.equal(agenda.save({text:'x'.repeat(121),when:start + 1}), false);
  assert.equal(agenda.save({text:' ',when:start + 1}), false);
  for (let i=0; i<maxReminders; i++) assert.ok(agenda.save({text:String(i),when:start + 1000-i}));
  assert.equal(agenda.save({text:'x',when:start + 1}), false);
  assert.equal(agenda.list()[0].text, String(maxReminders - 1));
  assert.equal(createAgenda('[null,{"when":7}]').list().length, 0);
});
