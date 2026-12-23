// The native recognizer can offer only these actions for manual review.
const allowed = new Map([
  'search plans', 'open assistant', 'what is next', 'show my tasks', 'how much time is left',
  'what is due', 'what is on my calendar', 'what do i have tomorrow', 'how am i doing today',
  'how did i do this week', 'how is my computer',
  'full screen', 'exit full screen', 'open calendar', 'world clocks', 'focus sounds', 'stop sound', 'open reminders', 'open apps', 'mini timer', 'give me a briefing', 'open focus view', 'focus history', 'focus rounds',
  'show status', 'what time is it', 'what day is it', 'open projects',
  'open activity', 'open settings', 'open plan', 'open reader',
  'switch to focus', 'switch to studio', 'switch to rest', 'switch to notes',
  'use tiled layout', 'use floating layout', 'start timer', 'pause timer',
  'resume timer', 'reset timer'
].map(command => [command, command]));
allowed.set('start a five minute timer', '5 minute timer');
allowed.set('start a twenty five minute timer', '25 minute timer');
allowed.set('start a fifty minute timer', '50 minute timer');

export const spokenPhrases = [...allowed.keys()];
export const spokenCommand = phrase => allowed.get(phrase);

export function createVoiceSession({ send, update, review, report, schedule = setTimeout, clear = clearTimeout }) {
  let seq = 0, id, timer, pending, state = 'idle', level = 0;
  function setState(next) {
    state = next;
    level = 0;
    update(next);
  }
  function finish(reason) {
    clear(timer);
    id = null;
    setState('idle');
    if (reason) report(reason);
  }
  function cancel(reason = 'cancelled') {
    if (!id) return;
    const previous = id;
    finish(reason);
    try { send({ type: 'cancel-voice', id: previous }); } catch { /* Native timeout still applies. */ }
  }
  return {
    get state() { return state; },
    get level() { return level; },
    start() {
      if (id || pending) return;
      id = ++seq;
      const current = id;
      setState('requesting');
      timer = schedule(() => { if (id === current) cancel('timeout'); }, 30000);
      try { send({ type: 'begin-voice', id }); }
      catch { finish('unavailable'); }
    },
    cancel,
    receive(data) {
      if (!id || data?.type !== 'voice' || data.id !== id) return;
      if (data.status === 'listening' && state === 'requesting') {
        setState('listening');
        clear(timer);
        timer = schedule(() => { if (id === data.id) cancel('timeout'); }, 11000);
      } else if (data.status === 'level' && state === 'listening') {
        level = Number.isFinite(data.level) ? Math.min(1, Math.max(0, data.level / 100)) : 0;
      } else if (data.status === 'review' && state === 'listening' && allowed.has(data.phrase)) {
        const command = allowed.get(data.phrase);
        finish();
        pending = command;
        review('Astral ' + data.phrase);
      } else {
        const known = ['unavailable', 'denied', 'timeout', 'cancelled', 'unrecognized'];
        finish(known.includes(data.status) ? data.status : 'unrecognized');
      }
    },
    take() {
      const command = pending;
      pending = undefined;
      return command;
    }
  };
}
