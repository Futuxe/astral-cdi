// Friendly commands map to the same finite set of actions as the palette.
const phrases = new Map([
  ['pc status', 'status'], ['pc info', 'status'], ['computer info', 'status'],
  ['system status', 'status'], ['show status', 'status'], ['stan systemu', 'status'],
  ['what time is it', 'time'], ['która godzina', 'time'], ['ktora godzina', 'time'],
  ['what day is it', 'date'], ['today', 'date'], ['data', 'date'],
  ['ustawienia', 'open settings'], ['projekty', 'open projects'], ['aktywność', 'open activity'],
  ['show projects', 'open projects'], ['show activity', 'open activity'],
  ['start timer', 'timer start'], ['pause timer', 'timer pause'], ['resume timer', 'timer start'],
  ['reset timer', 'timer reset'], ['speak', 'open reader'], ['read aloud', 'open reader']
]);

export function interpret(input) {
  const clean = input.trim().replace(/\s+/g, ' ').replace(/^astral[ ,]+/i, '');
  const speech = clean.match(/^(?:say|speak|powiedz) (.+)$/i);
  if (speech) return { action: 'reader', value: speech[1] };
  const lower = clean.toLowerCase().replace(/[?!]$/, '');
  const command = phrases.get(lower) ?? lower;
  const panels = new Map([['status', 'status'], ['open status', 'status'], ['time', 'time'],
    ['date', 'date'], ['open reader', 'reader']]);
  if (panels.has(command)) return { action: panels.get(command) };
  const duration = command.match(/^(?:start (?:a )?|set )?([1-9]|[1-8][0-9]|90)[ -]min(?:ute)?s?(?: timer)?$/);
  if (duration) return { action: 'duration', value: Number(duration[1]) };
  return { command: command
    .replace(/^(?:switch to|przełącz na) (?:workspace )?/, 'workspace ')
    .replace(/^use (tiled|floating) layout$/, 'layout $1') };
}

export function plainSpeech(text) {
  return text.replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+|[*_#\x60<>]/gi, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 600);
}

// Never let a browser choose a cloud fallback for private text.
export function localVoices(engine) {
  return (engine?.getVoices() ?? []).filter(voice => voice.localService === true);
}

export function preferredVoice(voices, selectedURI) {
  return voices.find(voice => voice.voiceURI === selectedURI)
    ?? voices.find(voice => /^en(?:[-_]|$)/i.test(voice.lang))
    ?? voices.find(voice => voice.default)
    ?? voices[0];
}

export function createReader(engine, Utterance, report) {
  let current = null;
  function cancel() {
    if (!current) return;
    current = null;
    engine.cancel();
    report('stopped');
  }
  return {
    cancel,
    get active() { return Boolean(current); },
    read(text, id) {
      const phrase = plainSpeech(text);
      const voice = localVoices(engine).find(item => item.voiceURI === id);
      if (!phrase || !voice || !Utterance) return false;
      cancel();
      try {
        const job = new Utterance(phrase);
        job.voice = voice;
        job.lang = voice.lang;
        const finish = state => {
          if (current !== job) return;
          current = null;
          report(state);
        };
        job.onend = () => finish('finished');
        job.onerror = () => finish('failed');
        current = job;
        report('speaking');
        engine.speak(job);
        return true;
      } catch {
        current = null;
        report('failed');
        return false;
      }
    }
  };
}

// Generate a plain-text draft only. The reader needs a separate user action.
export function briefing({ time, space, plan, timer, minutesToday, series, goal }) {
  const hour = time.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const lines = [
    greeting + '. It’s ' + time.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '.',
    'You’re in ' + space + '.'
  ];
  if (!plan.count) lines.push('No tasks planned here yet.');
  else if (plan.done === plan.count) lines.push(plan.count === 1 ? 'Your task is complete.' : 'All ' + plan.count + ' tasks are complete.');
  else {
    lines.push(plan.done + ' of ' + plan.count + ' tasks complete.');
    const next = plainSpeech(plan.next);
    if (next) lines.push('Up next, ' + next + '.');
  }
  if (series) lines.push((series.phase === 'rest' ? 'Break after round ' : 'Focus round ') + series.round + ' of ' + series.total + '.');
  const left = Math.ceil(timer.remaining / 60000);
  if (!left) lines.push('Your timer is complete.');
  else if (timer.running || timer.remaining < timer.minutes * 60000) {
    lines.push('The timer is ' + (timer.running ? 'running' : 'paused') + ' with ' + left + (left === 1 ? ' minute left.' : ' minutes left.'));
  }
  lines.push('You’ve completed ' + minutesToday + (minutesToday === 1 ? ' minute' : ' minutes') + ' of focus today.');
  if (goal > 0) lines.push(minutesToday >= goal ? 'Daily goal reached.' :
    (goal - minutesToday) + (goal - minutesToday === 1 ? ' minute' : ' minutes') + ' to your goal.');
  return lines.join(' ');
}
