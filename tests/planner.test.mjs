import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlanner, summary, readPlan, addTask, taskLimit, noteLimit } from '../planner.mjs';
import { createWorkspace } from '../dashboard.mjs';
import { parseCommand } from '../command-router.mjs';

test('workspace selection and independent layouts survive a restart', () => {
  const view = createWorkspace('{');
  view.select('Studio');
  view.setLayout('Floating');
  const next = createWorkspace(JSON.stringify(view.snapshot()));
  assert.equal(next.name, 'Studio');
  assert.equal(next.layout, 'Floating');
  next.select('Focus');
  assert.equal(next.layout, 'Tiled');
  assert.equal(createWorkspace('{"name":"bad","layouts":{"Focus":"bad"}}').name, 'Focus');
});

test('plans have isolated drafts, ordered tasks and a per-space save boundary', () => {
  const store = new Map();
  const storage = { load: k => store.get(k), save: (k, v) => store.set(k, JSON.stringify(v)) };
  const planner = createPlanner(storage);
  const draft = planner.draft('Focus');
  draft.note = 'First line\nSecond';
  assert.ok(addTask(draft, 'First'));
  assert.ok(addTask(draft, 'Second'));
  assert.equal(planner.get('Focus').tasks.length, 0);
  draft.tasks[0].done = true;
  planner.save('Focus', draft);
  draft.tasks[0].done = false;
  assert.deepEqual(summary(planner.get('Focus')), { count: 2, done: 1, next: 'Second', snippet: 'First line' });
  assert.equal(planner.get('Studio').note, '');
  assert.equal(createPlanner(storage).get('Focus').note, draft.note);
  assert.throws(() => planner.draft('Unknown'));
  assert.equal(store.size, 1);
});

test('bad storage and oversized entries are bounded, unsaved work stays in memory', () => {
  assert.deepEqual(readPlan('bad'), { note: '', tasks: [] });
  const plan = readPlan(JSON.stringify({ tasks: [null, 8, {text:' '}, {text: ' ok ', done:'false'}], note:'x'.repeat(8000) }));
  assert.equal(plan.note.length, noteLimit);
  assert.deepEqual(plan.tasks, [{ text: 'ok', done: false }]);
  assert.equal(addTask(plan, ' '), false);
  assert.equal(addTask(plan, 't'.repeat(121)), false);
  for (let i = 1; i < taskLimit; i++) assert.ok(addTask(plan, 'item'));
  assert.equal(addTask(plan, 'extra'), false);
  const planner = createPlanner({ load: () => null, save: () => false });
  assert.equal(planner.save('Notes', plan), false);
  assert.equal(planner.get('Notes').tasks.length, taskLimit);
});

test('palette treats a draft as data and never forwards its contents to another action', () => {
  assert.deepEqual(parseCommand('Astral, task Reset timer'), {ok: true, action: 'plan', value: {task: 'Reset timer'}});
  assert.deepEqual(parseCommand('note Bring USB to Lab'), {ok: true, action: 'plan', value: {line: 'Bring USB to Lab'}});
  assert.equal(parseCommand('note').ok, false);
  assert.equal(parseCommand('workspace notes').action, 'workspace');
});

test('all eight panel layouts keep each widget visible and persist independently', async () => {
  const { panelOrder } = await import('../dashboard.mjs');
  const arrangements = new Set();
  for (const mirror of [false, true]) {
    for (const clockBelow of [false, true]) {
      for (const timerBelow of [false, true]) {
        const view = createWorkspace();
        view.arrange({ mirror, clockBelow, timerBelow });
        const order = panelOrder(view.positions).flat();
        assert.deepEqual(order.slice().sort(), ['Clock', 'Plan', 'Timer', 'Workspaces']);
        arrangements.add(order.join(' '));
        view.select('Notes');
        assert.deepEqual(panelOrder(view.positions), [['Clock', 'Workspaces'], ['Timer', 'Plan']]);
        const restored = createWorkspace(JSON.stringify(view.snapshot()));
        restored.select('Focus');
        assert.deepEqual(panelOrder(restored.positions).flat(), order);
      }
    }
  }
  assert.equal(arrangements.size, 8);
});

test('layout and shortcut commands are bounded and do not accept arguments', () => {
  assert.equal(parseCommand('help').action, 'shortcuts');
  assert.equal(parseCommand('arrange panels').action, 'arrange');
  assert.equal(parseCommand('arrange panels elsewhere').ok, false);
  assert.equal(parseCommand('shortcuts change system').ok, false);
});
