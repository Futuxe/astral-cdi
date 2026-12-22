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

function validSeries(series) {
  return validMinutes(series?.work) && Number.isInteger(series.rest) && series.rest >= 1 && series.rest <= 30 &&
    Number.isInteger(series.total) && series.total >= 2 && series.total <= 8;
}
function restoreSeries(saved, timer) {
  if (!validSeries(saved) || !Number.isInteger(saved.round) || saved.round < 1 || saved.round > saved.total ||
      !['work', 'rest'].includes(saved.phase) || (saved.round === saved.total && saved.phase === 'rest') ||
      timer.minutes !== saved[saved.phase] || (!timer.running && !timer.remaining)) return null;
  const { work, rest, total, round, phase } = saved;
  return { work, rest, total, round, phase };
}
const validGoal = n => Number.isInteger(n) && n >= 0 && n <= 720;

export function createFocus(raw, now = Date.now) {
  let saved;
  try { saved = JSON.parse(raw); } catch { /* Start a new focus record. */ }
  const timer = createTimer(now, saved?.timer);
  let series = restoreSeries(saved?.series, timer);
  let goal = validGoal(saved?.goal) ? saved.goal : 0;
  const history = {};
  for (const { date, minutes, count } of week(now(), saved?.history ?? {})) {
    if (Number.isInteger(minutes) && minutes > 0 && minutes <= 10080 &&
        Number.isInteger(count) && count > 0 && count <= minutes) history[date] = { minutes, count };
  }
  function prune() {
    const dates = week(now(), history).map(entry => entry.date);
    for (const date of Object.keys(history)) if (!dates.includes(date)) delete history[date];
  }
  function nextRound() {
    series.round++;
    series.phase = 'work';
    timer.reset(series.work);
  }
  return {
    timer,
    get series() { return series ? { ...series } : null; },
    get goal() { return goal; },
    setGoal(minutes) {
      if (!validGoal(minutes)) throw new RangeError('goal');
      goal = minutes;
    },
    get canStartSeries() {
      return !series && !timer.running && (!timer.remaining || timer.remaining === timer.minutes * 60000);
    },
    startSeries(options) {
      if (!this.canStartSeries || !validSeries(options)) return false;
      const { work, rest, total } = options;
      series = { work, rest, total, round: 1, phase: 'work' };
      timer.reset(work);
      timer.start();
      return true;
    },
    skipRest() {
      if (series?.phase !== 'rest') return false;
      nextRound();
      return true;
    },
    reset() {
      timer.reset(series?.work ?? timer.minutes);
      series = null;
    },
    days: () => week(now(), history),
    snapshot() {
      prune();
      return { timer: timer.snapshot(), history: structuredClone(history), series: this.series, goal };
    },
    complete() {
      if (!timer.running) return false;
      const end = timer.snapshot().deadline;
      if (!timer.finishIfDue()) return false;
      // Schedule only the next phase. The user starts it explicitly.
      if (series?.phase === 'rest') {
        nextRound();
        return true;
      }
      const date = dateKey(new Date(end));
      const total = history[date] ?? { minutes: 0, count: 0 };
      history[date] = { minutes: total.minutes + timer.minutes, count: total.count + 1 };
      prune();
      if (series && series.round < series.total) {
        series.phase = 'rest';
        timer.reset(series.rest);
      } else series = null;
      return true;
    }
  };
}

export function mountFocus({ $, all, storage, openPanel, show, log, cancelAudio, onComplete, onDraw }) {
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
    const remaining = focus.goal - last.minutes;
    $('#today').textContent = last.minutes + (focus.goal ? ' / ' + focus.goal + ' min' : ' min today');
    $('#goal-progress').hidden = !focus.goal;
    $('#goal-progress').max = focus.goal || 1;
    $('#goal-progress').value = Math.min(focus.goal, last.minutes);
    $('#goal-message').textContent = !focus.goal ? 'No daily goal.' :
      remaining <= 0 ? 'Daily goal reached.' : remaining + ' min to go today.';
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
    const series = focus.series;
    const phase = series ? (series.phase === 'rest' ? 'Break ' : 'Focus ') + series.round + '/' + series.total : '';
    const remaining = timer.remaining;
    const seconds = Math.ceil(remaining / 1000);
    const total = timer.minutes * 60;
    const time = pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
    const started = remaining > 0 && remaining < total * 1000;
    const action = timer.running ? 'Pause' : started ? 'Resume' : 'Start';
    onDraw?.(seconds && (timer.running || started || series) ?
      { fraction: seconds / total, paused: !timer.running, rest: series?.phase === 'rest' } : null);
    $('#remaining').textContent = $('#quiet-time').textContent = time;
    $('#progress').setAttribute('stroke-dashoffset', 100 * (1 - seconds / total));
    $('#run-timer span').textContent = $('#quiet-toggle').textContent = action;
    $('#run-timer use').setAttribute('href', timer.running ? '#pause' : '#play');
    $('#current-session').textContent = (phase ? phase + ' · ' : '') + timer.minutes + ' min · ' + (timer.running ? 'Running' : !seconds ? 'Complete' : started ? 'Paused' : 'Ready');
    $('#custom-minutes').disabled = $('#custom-start').disabled = timer.running || Boolean(series);
    $('#reset-label').textContent = series ? 'End' : 'Reset';
    $('#reset-timer').title = series ? 'End rounds and reset the timer' : 'Reset timer';
    $('#round-open').textContent = series ? 'Manage focus rounds' : 'Set up focus rounds';
    if ($('#rounds').open) drawRounds();
    $('#quiet-progress').value = seconds / total;
    $('#quiet-caption').textContent = phase || (timer.running ? 'Focus in progress' : !seconds ? 'Session complete' : started ? 'Session paused' : 'Ready to focus');
    $('#timer-title').textContent = phase || (!seconds ? 'Time’s up' : 'Focus timer');
    document.title = timer.running ? time + ' · Astral' : title;
    for (const button of all('[data-minutes]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.minutes) === timer.minutes));
      button.disabled = timer.running || Boolean(series);
    }
  }
  function tick() {
    const completed = focus.series;
    const minutes = timer.minutes;
    if (focus.complete()) {
      persist();
      history();
      onComplete?.();
      const message = !completed ? 'Focus timer complete. Time for a break.' :
        !focus.series ? 'All focus rounds complete.' : completed.phase === 'rest' ?
        'Break complete. Start the next round when ready.' : 'Round complete. Start your break when ready.';
      log(completed ? message : minutes + ' min complete');
      show(message);
      $('#focus-announcement').textContent = message;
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
    const endingSeries = action === 'reset' && focus.series;
    if (action === 'reset') focus.reset();
    $('#focus-announcement').textContent = '';
    log(endingSeries ? 'Focus rounds ended' : { start: 'Timer started', pause: 'Timer paused', reset: 'Timer reset' }[action]);
    persist();
    draw();
  }
  function duration(minutes) {
    tick();
    if (focus.series) { show('End focus rounds before choosing a timer.'); return; }
    if (timer.running) { show('Pause the current timer first.'); return; }
    timer.reset(minutes);
    control('start');
  }
  function report() {
    tick();
    history();
    $('#custom-minutes').value = timer.minutes;
    $('#goal-minutes').value = focus.goal;
    openPanel('focus-report');
  }
  const fields = [$('#round-work'), $('#round-rest'), $('#round-count')];
  function options() {
    const [work, rest, total] = fields.map(field => field.valueAsNumber);
    return { work, rest, total };
  }
  function drawRounds() {
    const series = focus.series;
    const { work, rest, total } = options();
    for (const field of fields) field.disabled = Boolean(series);
    $('#round-start').hidden = Boolean(series);
    $('#round-start').disabled = !focus.canStartSeries || !validSeries({ work, rest, total });
    $('#round-end').hidden = !series;
    $('#round-skip').hidden = series?.phase !== 'rest';
    $('#round-preview').textContent = validSeries({ work, rest, total }) ?
      work * total + ' min of focus · ' + rest * (total - 1) + ' min of breaks' :
      'Use 1–90 minutes of focus, 1–30 minutes of rest and 2–8 rounds.';
    $('#round-status').textContent = series ? $('#current-session').textContent :
      focus.canStartSeries ? '' : 'Finish or reset the current timer to begin rounds.';
  }
  function rounds() {
    tick();
    const series = focus.series;
    if (series) {
      fields[0].value = series.work;
      fields[1].value = series.rest;
      fields[2].value = series.total;
    }
    drawRounds();
    openPanel('rounds');
  }
  for (const field of fields) field.addEventListener('input', drawRounds);
  $('#round-open').addEventListener('click', rounds);
  $('#round-start').addEventListener('click', () => {
    tick();
    if (!focus.startSeries(options())) { drawRounds(); return; }
    $('#rounds').close();
    $('#focus-announcement').textContent = 'Focus rounds started.';
    persist();
    draw();
    log('Focus rounds started');
  });
  $('#round-skip').addEventListener('click', () => {
    tick();
    if (!focus.skipRest()) return;
    $('#rounds').close();
    $('#focus-announcement').textContent = 'Break skipped.';
    persist();
    draw();
    log('Break skipped');
  });
  $('#round-end').addEventListener('click', () => {
    $('#rounds').close();
    control('reset');
  });
  $('#goal-save').addEventListener('click', () => {
    const input = $('#goal-minutes');
    if (!validGoal(input.valueAsNumber)) { input.reportValidity(); return; }
    focus.setGoal(input.valueAsNumber);
    persist();
    history();
    log(focus.goal ? 'Daily goal updated' : 'Daily goal disabled');
  });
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
    if (timer.running || focus.series) return;
    timer.reset(Number(button.dataset.minutes));
    persist();
    draw();
    log(timer.minutes + ' minute timer selected');
  });
  $('#custom-start').addEventListener('click', () => {
    if (timer.running || focus.series) return;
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
  return {
    tick, control, duration, report, rounds, quiet, timer, days: focus.days,
    get series() { return focus.series; },
    get goal() { return focus.goal; },
    minutesToday: () => focus.days().at(-1).minutes
  };
}
