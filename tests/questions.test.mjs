import test from 'node:test';
import assert from 'node:assert/strict';
import { respond, questionTopic } from '../questions.mjs';
import { parseCommand, dispatchCommand } from '../command-router.mjs';

const time = new Date(2026, 11, 31, 23, 55);
const sample = {
  time, space: 'Studio', plan: { count: 6, done: 2, next: 'Review the score', snippet: 'Private note' },
  openTasks: ['Review the score', 'Edit vocals', 'Fix drums', 'Check the mix'],
  timer: { minutes: 25, remaining: 600000, running: true }, series: null, goal: 50,
  days: [{minutes: 40, count: 2, label: 'Wed'}, {minutes: 25, count: 1, label: 'Thu'}],
  reminders: [{when: +time - 1000, text: 'Old item'}, {when: +time + 600000, text: 'New year'}],
  resources: [['Processor load', '33%'], ['Memory in use', '3.2 GiB']]
};

test('questions keep existing commands intact and only return an answer destination', () => {
  for (const [q, topic] of [['What’s next?', 'next'], ['Astral, how did I do this week?', 'week'],
    ['Show my tasks', 'tasks'], ['What’s on my calendar?', 'today']]) {
    assert.equal(parseCommand(q).action, 'ask');
    assert.equal(questionTopic(q), topic);
  }
  for (const [q, action] of [['brief me','briefing'], ['help','shortcuts'], ['time in Tokyo','answer'],
    ['task What is due?', 'plan'], ['remind me in 5 minutes to check', 'reminders']])
    assert.equal(parseCommand(q).action, action);
  let asked;
  const r = dispatchCommand('ask open calculator', {ask: q => { asked = q; }});
  assert.equal(asked, 'open calculator');
  assert.equal(r.action, 'ask');
  assert.equal(respond(asked, sample).topic, 'help');
  assert.equal(respond('open calculator', sample).action, 'commands');
});

test('workspace answers are bounded and omit notes and completed tasks', () => {
  const next = respond('What should I work on?', sample);
  assert.match(next.body, /Studio\nReview the score/);
  assert.doesNotMatch(next.body, /Private|vocals/);
  const list = respond('Show my tasks', sample);
  assert.match(list.body, /4 open tasks/);
  assert.match(list.body, /Plus 1 more/);
  assert.doesNotMatch(list.body, /Check the mix/);
  assert.match(respond('What is next?', {...sample, openTasks: []}).body, /finished/);
  assert.match(respond('What is next?', {...sample, plan: {count:0}, openTasks: []}).body, /empty/);
  assert.doesNotMatch(respond('give me a briefing', sample).body, /Private/);
});

test('time and calendar answers respect midnight, pending items and conversational context', () => {
  assert.match(respond('When does my timer end?', sample).body, /00:05 tomorrow/);
  assert.match(respond('What is on my calendar?', sample).body, /Old item/);
  assert.match(respond('What about tomorrow?', sample, 'today').body, /New year/);
  assert.doesNotMatch(respond('What is due?', sample).body, /New year/);
  assert.doesNotMatch(respond('What’s coming up?', sample).body, /Old item/);
  assert.match(respond('And today?', sample, 'week').body, /25 minutes to your goal/);
  assert.match(respond('What about this week?', sample, 'goal').body, /65 minutes across 3 sessions/);
  assert.match(respond('And in Tokyo?', sample, 'city').body, /Tokyo/);
  assert.equal(respond('And in Tokyo?', sample).topic, 'help');
  assert.equal(respond('8 GiB to MiB', sample).body, '8,192 MiB');
  assert.match(respond('=1 / 0', sample).body, /zero/);
});

test('resource data is drawn only from supplied Windows samples', () => {
  assert.match(respond('How is my PC?', sample).body, /33%/);
  assert.match(respond('How is my computer?', {...sample, resources: []}).body, /No Windows readings/);
});
