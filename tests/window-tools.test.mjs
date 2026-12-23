import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, dispatchCommand } from '../command-router.mjs';
import { mountWindowTools } from '../window-tools.mjs';

test('desktop commands are unavailable in the browser preview', () => {
  const handlers = mountWindowTools({ desktop: false });
  for (const command of ['open apps', 'open paint', 'mini timer']) {
    assert.equal(dispatchCommand(command, handlers).error, 'handler_unavailable');
  }
});
test('app requests only select one of three fixed Windows utilities', () => {
  const seen = [];
  for (const command of ['open calculator', 'launch notepad', 'paint']) {
    dispatchCommand(command, { apps: id => seen.push(id) });
  }
  assert.deepEqual(seen, ['calculator', 'notepad', 'paint']);
  for (const command of ['open paint abc', 'open calc.exe', 'open unknown', 'notepad /?', 'paint.exe', 'open file.txt']) {
    assert.equal(parseCommand(command).ok, false);
  }
  assert.equal(parseCommand('mini mode').action, 'mini');
});

function harness() {
  const ui = new Map(), sent = [], logs = [], panels = [];
  class Item extends EventTarget {
    dataset = {};
    hidden = true;
    focus() { this.focused = true; }
    click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
    setAttribute(key, value) { this[key] = value; }
  }
  const $ = id => { if (id === 'dialog[open]') return null; if (!ui.has(id)) ui.set(id, new Item()); return ui.get(id); };
  const root = new Item();
  const desktop = Object.assign(new EventTarget(), { postMessage: value => sent.push(value) });
  const reply = data => desktop.dispatchEvent(Object.assign(new Event('message'), {data}));
  const target = new Item();
  target.dataset.app = 'notepad';
  const actions = mountWindowTools({ desktop, root, $, all: () => [target],
    openPanel: name => panels.push(name), log: name => logs.push(name), show() {}, cancelAudio() {} });
  return { $, root, sent, reply, actions, logs, panels, target };
}

test('typing opens the chooser, only a button requests a native confirmation', () => {
  const { actions, target, sent, panels, reply, logs } = harness();
  dispatchCommand('open notepad', actions);
  assert.deepEqual(panels, ['apps']);
  assert.ok(target.focused);
  assert.equal(sent.length, 0);
  target.click();
  target.click();
  assert.deepEqual(sent, [{type: 'choose-app', app: 'notepad'}]);
  reply({ type: 'app-result', status: 'cancelled' });
  assert.equal(target.disabled, false);
  assert.deepEqual(logs, ['Launch cancelled.']);
  target.click();
  reply({ type: 'app-result', status: 'unavailable' });
  assert.equal(target.disabled, false);
  assert.match(logs.at(-1), /could not open/);
});

test('pin state and restore reflect native acknowledgement', () => {
  const { $, root, actions, sent, reply } = harness();
  actions.mini();
  assert.equal(root.dataset.mini, undefined);
  reply({type:'window-state', mini:true, pinned:true});
  assert.equal(root.dataset.mini, 'on');
  assert.equal($('#quiet-controls').hidden, false);
  $('#mini-pin').click();
  reply({type:'window-state', mini:true, pinned:false});
  assert.equal($('#mini-pin')['aria-pressed'], 'false');
  $('#mini-return').click();
  reply({type:'window-state', mini:false, pinned:false});
  assert.equal(root.dataset.mini, 'off');
  assert.equal($('#quiet-controls').hidden, true);
  assert.deepEqual(sent.map(s => s.type), ['mini-enter', 'mini-pin', 'mini-exit']);
});

test('fullscreen button and commands wait for native acknowledgement and restore', () => {
  const { $, root, actions, sent, reply } = harness();
  $('#fullscreen').click();
  assert.equal(sent[0].type, 'fullscreen-enter');
  assert.equal(root.dataset.fullscreen, undefined);
  reply({ type: 'fullscreen-state', active: true, ok: true });
  assert.equal(root.dataset.fullscreen, 'on');
  assert.equal($('#fullscreen')['aria-pressed'], 'true');
  dispatchCommand('exit fullscreen', actions);
  assert.equal(sent.at(-1).type, 'fullscreen-exit');
  reply({ type: 'fullscreen-state', active: false, ok: true });
  assert.equal(root.dataset.fullscreen, 'off');
  dispatchCommand('full screen', actions);
  assert.equal(sent.at(-1).type, 'fullscreen-enter');
});
