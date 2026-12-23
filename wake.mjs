import { spokenCommand } from './voice.mjs';

// Session permission is granted only by the native confirmation. Unsolicited
// messages, stale sessions and transcripts outside the shared list are ignored.
export function createWakeSession({ send, update, command, report, schedule = setTimeout, clear = clearTimeout }) {
  let seq = 0, id, timer, state = 'off', level = 0;
  function change(next) {
    clear(timer);
    state = next;
    level = 0;
    update(next);
  }
  function finish(reason) {
    id = null;
    change('off');
    if (reason) report(reason);
  }
  function post(action) {
    try { send({ type: 'wake-' + action, id }); return true; }
    catch { finish('unavailable'); return false; }
  }
  function stop() {
    if (!id || state === 'stopping') return;
    change('stopping');
    post('stop');
  }
  function start() {
    if (state !== 'off') return;
    id = ++seq;
    const current = id;
    change('requesting');
    if (post('start')) timer = schedule(() => {
      if (id === current && state === 'requesting') stop();
    }, 45000);
  }
  function cancelTurn() {
    if (state !== 'awake') return;
    change('waiting');
    post('cancel');
  }
  function pause(on) {
    if (on && ['waiting', 'awake'].includes(state)) {
      change('paused');
      post('pause');
    } else if (!on && state === 'paused') {
      change('resuming');
      post('resume');
    }
  }
  function receive(data) {
    if (!id || data?.type !== 'wake' || data.id !== id) return;
    const { status, phrase } = data;
    if (['denied', 'unavailable', 'off'].includes(status)) { finish(status); return; }
    if (state === 'stopping' || state === 'paused') return;
    if (status === 'waiting') {
      change('waiting');
      return;
    }
    if (!['waiting', 'awake'].includes(state)) return;
    if (status === 'level' && state === 'awake') {
      level = Number.isFinite(data.level) ? Math.min(1, Math.max(0, data.level / 100)) : 0;
    } else if (status === 'awake') {
      change('awake');
      const current = id;
      timer = schedule(() => { if (id === current) cancelTurn(); }, 8500);
    } else if (status === 'command') {
      const known = spokenCommand(phrase);
      change('waiting');
      if (known) command(known, phrase);
    } else if (status === 'timeout' || status === 'retry') {
      change('waiting');
      report(status);
    }
  }
  return {
    get state() { return state; },
    get active() { return state !== 'off'; },
    get level() { return level; },
    start, stop, cancelTurn, pause, receive
  };
}

// A wake word must never silently discard the current timer or overwrite a plan.
export function reviewWakeCommand(intent, timer, reviewAll) {
  if (reviewAll || !intent.ok) return true;
  if (intent.action === 'timer') return intent.value === 'reset';
  if (intent.action === 'duration') return timer.remaining > 0 && timer.remaining < timer.minutes * 60000;
  return !['ask', 'plan', 'find', 'calendar', 'clocks', 'status', 'activity', 'projects', 'settings',
    'apps', 'mini', 'sound', 'stopSound', 'reader', 'briefing', 'reminders', 'quiet', 'rounds',
    'history', 'time', 'date', 'workspace', 'layout', 'fullscreen'].includes(intent.action);
}
