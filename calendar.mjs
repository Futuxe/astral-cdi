import { dateKey } from './focus.mjs';
import { occurrenceOn, dueAt } from './reminders.mjs';

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const dayName = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const noon = (date, offset = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);

export function shiftMonth(date, offset) {
  const last = new Date(date.getFullYear(), date.getMonth() + offset + 1, 0, 12);
  last.setDate(Math.min(last.getDate(), date.getDate()));
  return last;
}

export function monthDays(date) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1, 12);
  const start = noon(first, -((first.getDay() + 6) % 7));
  const size = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12).getDate();
  const length = Math.ceil((size + (first.getDay() + 6) % 7) / 7) * 7;
  return Array.from({ length }, (_, i) => noon(start, i));
}

export function eventsOn(items, day, now) {
  const events = [];
  for (const item of items) {
    const when = occurrenceOn(item, day);
    if (when === null) continue;
    const projected = when !== dueAt(item);
    if (projected && when < now) continue;
    events.push({ when, text: item.text, projected, due: when <= now });
  }
  return events.sort((a, b) => a.when - b.when);
}

export function draftTime(date, now) {
  const morning = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 9);
  if (+morning > now) return +morning;
  const future = Math.ceil(now / 60000) * 60000;
  for (const minutes of [15, 5, 1, 0]) {
    const time = future + minutes * 60000;
    if (time > now && dateKey(new Date(time)) === dateKey(date)) return time;
  }
  return null;
}

export function mountCalendar({ $, openPanel, reminders, focus, log }) {
  const panel = $('#calendar');
  const grid = $('#calendar-grid');
  const list = $('#calendar-list');
  const add = $('#calendar-create');
  let chosen, lastMinute;
  const inRange = day => day.getFullYear() >= 1971 && day.getFullYear() <= 9998;

  function select(day, moveFocus = false) {
    if (!inRange(day)) return;
    chosen = day;
    const now = Date.now();
    const today = dateKey(new Date(now));
    const selected = dateKey(chosen);
    const items = reminders.list();
    lastMinute = Math.floor(now / 60000);
    $('#calendar-month').textContent = monthName.format(chosen);
    $('#calendar-back').disabled = !inRange(shiftMonth(chosen, -1));
    $('#calendar-next').disabled = !inRange(shiftMonth(chosen, 1));
    grid.replaceChildren();
    let active;
    for (const date of monthDays(chosen)) {
      const key = dateKey(date);
      const count = eventsOn(items, date, now).length;
      const button = document.createElement('button');
      button.textContent = date.getDate();
      button.dataset.outside = String(date.getMonth() !== chosen.getMonth());
      button.dataset.events = String(count > 0);
      button.tabIndex = key === selected ? 0 : -1;
      button.disabled = !inRange(date);
      button.setAttribute('aria-pressed', String(key === selected));
      button.setAttribute('aria-label', dayName.format(date) + (count ? ', ' + count + (count === 1 ? ' reminder' : ' reminders') : ''));
      if (key === today) button.setAttribute('aria-current', 'date');
      button.addEventListener('click', () => select(date, true));
      grid.append(button);
      if (key === selected) active = button;
    }
    const events = eventsOn(items, chosen, now);
    const stats = focus.days().find(entry => entry.date === selected);
    const info = stats ? ' · ' + stats.minutes + ' min focused' : '';
    $('#calendar-summary').textContent = dayName.format(chosen) + info + ' · ' +
      (events.length || 'No') + (events.length === 1 ? ' reminder' : ' reminders');
    list.replaceChildren();
    for (const event of events) {
      const row = document.createElement('li');
      const time = document.createElement('time');
      time.dateTime = new Date(event.when).toISOString();
      time.textContent = clock.format(event.when);
      const label = document.createElement('span');
      label.textContent = event.text;
      const state = document.createElement('small');
      state.textContent = event.projected ? 'Repeat' : event.due ? 'Due' : '';
      row.dataset.due = String(event.due);
      row.append(time, label, state);
      list.append(row);
    }
    add.hidden = !draftTime(chosen, now);
    if (moveFocus) active.focus({ preventScroll: true });
  }
  function open() {
    select(noon(new Date()));
    openPanel('calendar');
    grid.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
    log('Calendar opened');
  }
  function tick() {
    if (panel.open && Math.floor(Date.now() / 60000) !== lastMinute) {
      select(chosen, grid.contains(document.activeElement));
    }
  }
  grid.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[event.key];
    if (step) {
      event.preventDefault();
      select(noon(chosen, step), true);
    } else if (event.key === 'PageDown' || event.key === 'PageUp') {
      event.preventDefault();
      select(shiftMonth(chosen, event.key === 'PageDown' ? 1 : -1), true);
    }
  });
  $('#date').addEventListener('click', open);
  $('#calendar-back').addEventListener('click', () => select(shiftMonth(chosen, -1)));
  $('#calendar-next').addEventListener('click', () => select(shiftMonth(chosen, 1)));
  $('#calendar-today').addEventListener('click', () => select(noon(new Date()), true));
  $('#calendar-review').addEventListener('click', () => reminders.open());
  add.addEventListener('click', () => {
    const when = draftTime(chosen, Date.now());
    if (when) reminders.open({ when });
    else select(chosen);
  });
  panel.addEventListener('close', () => {
    if (panel.open) return;
    list.replaceChildren();
    grid.replaceChildren();
  });
  return { open, tick };
}
