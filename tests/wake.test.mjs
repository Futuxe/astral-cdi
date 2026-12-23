import test from 'node:test';
import assert from 'node:assert/strict';
import { createWakeSession, reviewWakeCommand } from '../wake.mjs';
import { parseCommand } from '../command-router.mjs';

function harness() {
  const events = [], sent = [], commands = [], timers = [], reports = [];
  const session = createWakeSession({
    send: data => sent.push(data), update: status => events.push(status),
    command: command => commands.push(command), report: reason => reports.push(reason),
    schedule: fn => timers.push(fn), clear() {}
  });
  const reply = (status, phrase, id = 1) => session.receive({ type:'wake', status, id, phrase, level:80 });
  return { session, events, sent, commands, timers, reports, reply };
}

test('wake is off by default and requires an approved native session', () => {
  const { session, sent, reply, commands, reports } = harness();
  assert.equal(session.active, false);
  reply('waiting');
  reply('command','open projects');
  assert.equal(sent.length, 0);
  session.start();
  session.start();
  assert.deepEqual(sent, [{type:'wake-start', id:1}]);
  reply('command','open projects');
  reply('denied');
  assert.equal(session.state, 'off');
  assert.deepEqual(reports, ['denied']);
  assert.deepEqual(commands, []);
});

test('the standby meter is silent, waking alone does nothing and approved commands return to standby', () => {
  const { session, commands, reply } = harness();
  session.start();
  reply('waiting');
  reply('level');
  assert.equal(session.level, 0);
  reply('awake');
  reply('level');
  assert.equal(session.level, .8);
  assert.deepEqual(commands, []);
  reply('command','show status');
  assert.equal(session.state, 'waiting');
  assert.equal(session.level, 0);
  reply('command','start a twenty five minute timer');
  reply('command','scan projects');
  reply('command','open notepad');
  reply('command','task external message');
  assert.deepEqual(commands, ['show status', '25 minute timer']);
});

test('a cancel, pause, timeout or old session cannot leak a command into the next session', () => {
  const { session, reply, commands, timers, sent } = harness();
  session.start();
  reply('waiting');
  reply('awake');
  timers.at(-1)();
  assert.equal(sent.at(-1).type, 'wake-cancel');
  reply('waiting');
  session.pause(true);
  assert.equal(sent.at(-1).type, 'wake-pause');
  reply('command','show status');
  session.pause(false);
  assert.equal(sent.at(-1).type, 'wake-resume');
  reply('waiting');
  session.stop();
  reply('command','show status');
  assert.equal(sent.at(-1).type, 'wake-stop');
  reply('off');
  session.start();
  reply('waiting', null, 2);
  timers[0]();
  reply('command','show status',1);
  reply('off', null, 1);
  assert.equal(session.state, 'waiting');
  reply('command','full screen',2);
  assert.deepEqual(commands, ['full screen']);
  reply('unavailable', null, 2);
  assert.equal(session.state, 'off');
});

test('voice actions that replace timers require review, and all actions can require it', () => {
  const timer = { minutes:25, remaining: 60000 };
  for (const command of ['timer reset','25 minute timer','scan projects','open unknown'])
    assert.ok(reviewWakeCommand(parseCommand(command), timer, false));
  for (const command of ['timer pause', 'what is next', 'open reminders', 'full screen']) {
    assert.equal(reviewWakeCommand(parseCommand(command), timer, false), false);
    assert.ok(reviewWakeCommand(parseCommand(command), timer, true));
  }
});
