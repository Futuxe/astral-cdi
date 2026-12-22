import { createAgenda, dueAt, inputTime, maxReminders, isWeekday, repeatOf } from './reminders.mjs';

export function mountReminders({ $, storage, openPanel, root, log, chime }) {
  const agenda = createAgenda(storage.load('reminders'));
  const panel = $('#reminders');
  const list = $('#reminder-list');
  const text = $('#reminder-text');
  const date = $('#reminder-time');
  const repeat = $('#reminder-repeat');
  const feedback = $('#reminder-feedback');
  const banner = $('#reminder-alert');
  const undo = $('#undo-reminder');
  const format = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  let editing = null, lastDue = '', lastCount = -1;
  let opening = false, alertUntil = 0;
  function edit(item = {}) {
    editing = item.id ?? null;
    text.value = item.text || '';
    date.value = inputTime(item.when || Math.ceil(Date.now() / 60000) * 60000 + 15 * 60000);
    repeat.value = repeatOf(item);
    $('#reminder-save').textContent = editing ? 'Save changes' : 'Add reminder';
    $('#reminder-reset').hidden = !editing;
    feedback.textContent = '';
  }
  function persist(message) {
    const saved = storage.save('reminders', agenda.list());
    feedback.textContent = saved ? message : 'Storage unavailable. Changes last only in this window.';
    log(message);
    lastCount = -1;
    draw();
    tick();
  }
  function save() {
    const when = new Date(date.value).getTime();
    if (!text.value.trim()) { feedback.textContent = 'Enter a reminder.'; text.focus(); return; }
    if (!date.value || !Number.isFinite(when) || inputTime(when) !== date.value || when <= Date.now()) {
      feedback.textContent = 'Choose a future local date and time.';
      date.focus();
      return;
    }
    if (repeat.value === 'weekdays' && !isWeekday(new Date(when))) {
      feedback.textContent = 'Choose a Monday through Friday for the first weekday reminder.';
      date.focus();
      return;
    }
    const ok = agenda.save({ text: text.value, when, repeat: repeat.value }, editing);
    if (!ok) { feedback.textContent = 'Limit of ' + maxReminders + ' reminders reached.'; return; }
    const changed = Boolean(editing);
    edit();
    persist(changed ? 'Reminder updated' : 'Reminder saved');
    text.focus();
  }
  function draw() {
    list.replaceChildren();
    undo.hidden = !agenda.canUndo;
    $('#reminder-total').textContent = agenda.list().length + ' / ' + maxReminders;
    for (const [index, item] of agenda.list().entries()) {
      const row = document.createElement('li');
      const info = document.createElement('div');
      const title = document.createElement('strong');
      const time = document.createElement('time');
      const buttons = document.createElement('div');
      const when = dueAt(item);
      const due = when <= Date.now();
      title.textContent = item.text;
      time.dateTime = new Date(when).toISOString();
      time.textContent = (due ? 'Due · ' : item.snoozedUntil ? 'Snoozed · ' : '') +
        format.format(when) + (item.repeat === 'once' ? '' : ' · ' + item.repeat);
      row.dataset.due = String(due);
      info.append(title, time);
      function add(label, callback) {
        const button = document.createElement('button');
        button.textContent = label;
        button.setAttribute('aria-label', label + ' reminder ' + (index + 1));
        button.addEventListener('click', callback);
        buttons.append(button);
      }
      function change(action, message) {
        if (!agenda[action](item.id)) return;
        if (editing === item.id) edit();
        persist(message);
        undo.focus();
      }
      if (due) {
        add('Done', () => change('complete', item.repeat === 'once' ? 'Reminder completed' : 'Next occurrence scheduled'));
        add('+5 min', () => change('snooze', 'Snoozed for five minutes'));
      }
      add('Edit', () => { edit(item); text.focus(); });
      add(item.repeat === 'once' ? 'Remove' : 'Stop repeat', () => change('remove', 'Reminder removed'));
      row.append(info, buttons);
      list.append(row);
    }
  }
  function open(draft) {
    alertUntil = 0;
    edit(draft);
    draw();
    openPanel('reminders');
    text.focus();
  }
  function tick() {
    const due = agenda.due();
    const items = agenda.list();
    const signature = due.map(item => item.id + '/' + dueAt(item)).join();
    const mini = root.dataset.mini === 'on';
    if (due.length && signature !== lastDue) alertUntil = Date.now() + 15000;
    banner.hidden = mini || !due.length || Boolean($('dialog[open]')) ||
      (root.dataset.quiet !== 'on' && Date.now() >= alertUntil);
    $('#mini-due').hidden = !mini || !due.length;
    if (signature === lastDue && items.length === lastCount) return;
    const previous = new Set(lastDue.split(','));
    if (due.some(item => !previous.has(item.id + '/' + dueAt(item)))) {
      log('Reminder due');
      chime?.();
    }
    lastCount = items.length;
    lastDue = signature;
    const label = due.length + (due.length === 1 ? ' reminder due' : ' reminders due');
    $('#reminder-count').textContent = due.length ? String(due.length) : '';
    $('#reminder-open').title = due.length ? label : items.length ? 'Next reminder · ' + format.format(dueAt(items[0])) : 'Reminders';
    $('#reminder-open').setAttribute('aria-label', due.length ? label : 'Reminders');
    $('#due-count').textContent = label;
    $('#mini-due').textContent = label;
    if (panel.open) draw();
  }
  $('#reminder-open').addEventListener('click', () => open());
  $('#quick-reminders').addEventListener('click', () => open());
  $('#reminder-save').addEventListener('click', save);
  $('#reminder-reset').addEventListener('click', () => { edit(); text.focus(); });
  $('#reminder-text').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); save(); }
  });
  undo.addEventListener('click', () => {
    if (!agenda.undo()) return;
    if (editing !== null) edit();
    persist('Reminder change undone');
    text.focus();
  });
  banner.addEventListener('click', () => {
    if (root.dataset.quiet === 'on') $('#quiet-exit').click();
    open();
  });
  $('#mini-due').addEventListener('click', () => {
    opening = true;
    $('#mini-return').click();
  });
  document.addEventListener('astral-window-change', () => {
    if (opening && root.dataset.mini !== 'on') { opening = false; open(); }
    tick();
  });
  panel.addEventListener('close', () => {
    if (panel.open) return;
    text.value = '';
    editing = null;
    list.replaceChildren();
    tick();
  });
  tick();
  return { open, tick, list: agenda.list };
}
