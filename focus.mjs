import { createTimer, validMinutes } from './dashboard.mjs';

// Use calendar dates, not 24-hour differences. A local day can be 23 or 25 hours.
const pad = n => String(n).padStart(2, '0');
export const dateKey = date => [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });
export function week(now, history) {
  const end = new Date(now);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6 + index, 12);
    const date = dateKey(day);
    return { date, label: weekday.format(day), minutes: history[date]?.minutes ?? 0, count: history[date]?.count ?? 0 };
  });
}

export function createFocus(raw, now = Date.now) {
  let saved;
  try { saved = JSON.parse(raw); } catch { /* Start a new focus record. */ }
  const timer = createTimer(now, saved?.timer);
  const history = {};
  for (const { date, minutes, count } of week(now(), saved?.history ?? {})) {
    if (Number.isInteger(minutes) && minutes > 0 && minutes <= 10080 &&
        Number.isInteger(count) && count > 0 && count <= minutes) history[date] = { minutes, count };
  }
  function prune() {
    const dates = week(now(), history).map(entry => entry.date);
    for (const date of Object.keys(history)) if (!dates.includes(date)) delete history[date];
  }
  return {
    timer,
    days: () => week(now(), history),
    snapshot() {
      prune();
      return { timer: timer.snapshot(), history: structuredClone(history) };
    },
    complete() {
      if (!timer.running) return false;
      const end = timer.snapshot().deadline;
      if (!timer.finishIfDue()) return false;
      const date = dateKey(new Date(end));
      const total = history[date] ?? { minutes: 0, count: 0 };
      history[date] = { minutes: total.minutes + timer.minutes, count: total.count + 1 };
      prune();
      return true;
    }
  };
}

export function mountFocus({ $, all, storage, openPanel, show, log, cancelAudio, onComplete }) {
  const focus = createFocus(storage.load('focus'));
  const { timer } = focus;
  const root = document.documentElement;
  const title = document.title;
  let today;
  let warned = false;

  function persist() {
    if (!storage.save('focus', focus.snapshot()) && !warned) {
      warned = true;
      show('Storage unavailable. This timer lasts until the window closes.');
      log('Timer storage unavailable');
    }
  }
  function history() {
    const days = focus.days();
    const last = days.at(-1);
    today = last.date;
    $('#today').textContent = last.minutes + ' min today';
    $('#total').textContent = days.reduce((sum, day) => sum + day.minutes, 0) + ' min';
    const count = days.reduce((sum, day) => sum + day.count, 0);
    $('#sessions').textContent = count + (count === 1 ? ' session' : ' sessions');
    const chart = $('#week');
    chart.replaceChildren();
    const peak = Math.max(1, ...days.map(day => day.minutes));
    for (const day of days) {
      const col = document.createElement('li');
      const bar = document.createElement('div');
      const minutes = document.createElement('strong');
      const date = document.createElement('time');
      date.dateTime = day.date;
      date.textContent = day.label;
      minutes.textContent = day.minutes;
      bar.style.setProperty('--value', (day.minutes * 100 / peak) + '%');
      col.setAttribute('aria-label', day.date + ', ' + day.minutes + ' minutes, ' + day.count + ' sessions');
      col.title = col.getAttribute('aria-label');
      col.append(minutes, bar, date);
      chart.append(col);
    }
  }
  function draw() {
    const seconds = Math.ceil(timer.remaining / 1000);
    const total = timer.minutes * 60;
    const time = pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
    const action = timer.running ? 'Pause' : seconds && seconds < total ? 'Resume' : 'Start';
    $('#remaining').textContent = $('#quiet-time').textContent = time;
    $('#progress').setAttribute('stroke-dashoffset', 100 * (1 - seconds / total));
    $('#run-timer span').textContent = $('#quiet-toggle').textContent = action;
    $('#run-timer use').setAttribute('href', timer.running ? '#pause' : '#play');
    $('#current-session').textContent = timer.minutes + ' min · ' + (timer.running ? 'Running' : !seconds ? 'Complete' : seconds < total ? 'Paused' : 'Ready');
    $('#custom-minutes').disabled = $('#custom-start').disabled = timer.running;
    $('#quiet-progress').value = seconds / total;
    $('#quiet-caption').textContent = timer.running ? 'Focus in progress' : !seconds ? 'Session complete' : seconds < total ? 'Session paused' : 'Ready to focus';
    $('#timer-title').textContent = !seconds ? 'Time’s up' : 'Focus timer';
    document.title = timer.running ? time + ' · Astral' : title;
    for (const button of all('[data-minutes]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.minutes) === timer.minutes));
      button.disabled = timer.running;
    }
  }
  function tick() {
    if (focus.complete()) {
      persist();
      history();
      onComplete?.();
      log(timer.minutes + ' min complete');
      show('Focus timer complete. Time for a break.');
      $('#focus-announcement').textContent = 'Focus timer complete.';
      draw();
    } else if (timer.running) draw();
    if (dateKey(new Date()) !== today) history();
  }
  function control(action) {
    tick();
    if (action === 'start' && timer.running) { show('Timer is already running.'); return; }
    if (action === 'pause' && !timer.running) { show('Timer is not running.'); return; }
    if (action === 'start') timer.start();
    if (action === 'pause') timer.pause();
    if (action === 'reset') timer.reset();
    $('#focus-announcement').textContent = '';
    log({ start: 'Timer started', pause: 'Timer paused', reset: 'Timer reset' }[action]);
    persist();
    draw();
  }
  function duration(minutes) {
    tick();
    if (timer.running) { show('Pause the current timer first.'); return; }
    timer.reset(minutes);
    control('start');
  }
  function report() {
    tick();
    history();
    $('#custom-minutes').value = timer.minutes;
    openPanel('focus-report');
  }
  function quiet(on) {
    cancelAudio();
    root.dataset.quiet = on ? 'on' : 'off';
    $('#quiet-controls').hidden = !on;
    if (on) $('#quiet-toggle').focus();
    else $('#quiet-enter').focus();
    log(on ? 'Focus view opened' : 'Dashboard restored');
  }
  $('#focus-history').addEventListener('click', report);
  $('#quiet-enter').addEventListener('click', () => quiet(true));
  $('#quiet-exit').addEventListener('click', () => quiet(false));
  for (const id of ['#run-timer', '#quiet-toggle']) {
    $(id).addEventListener('click', () => control(timer.running ? 'pause' : 'start'));
  }
  $('#reset-timer').addEventListener('click', () => control('reset'));
  for (const button of all('[data-minutes]')) button.addEventListener('click', () => {
    if (timer.running) return;
    timer.reset(Number(button.dataset.minutes));
    persist();
    draw();
    log(timer.minutes + ' minute timer selected');
  });
  $('#custom-start').addEventListener('click', () => {
    if (timer.running) return;
    const input = $('#custom-minutes');
    if (!validMinutes(input.valueAsNumber)) { input.reportValidity(); return; }
    $('#focus-report').close();
    duration(input.valueAsNumber);
  });
  $('#custom-minutes').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); $('#custom-start').click(); }
  });
  history();
  draw();
  return { tick, control, duration, report, quiet, timer, minutesToday: () => focus.days().at(-1).minutes };
}
