export const maxReminders = 32;
const minute = 60_000;
const pad = value => String(value).padStart(2, '0');

export function inputTime(ms) {
  const d = new Date(ms);
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-') +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + (d.getSeconds() ? ':' + pad(d.getSeconds()) : '');
}

const weekdays = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const repeats = ['once', 'daily', 'weekdays', 'weekly'];
export const repeatOf = item => repeats.includes(item.repeat) ? item.repeat : item.daily === true ? 'daily' : 'once';
export const isWeekday = date => date.getDay() !== 0 && date.getDay() !== 6;

function wallTime(when) {
  const d = new Date(when);
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
}
function onDate(day, seconds) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, seconds).getTime();
}
function scheduled(day, repeat, weekday) {
  return repeat === 'daily' || (repeat === 'weekdays' && isWeekday(day)) ||
    (repeat === 'weekly' && day.getDay() === weekday);
}

// Advance by local calendar day. Keep the requested clock time even after a
// daylight saving transition that temporarily skips the requested hour.
function nextTime(now, seconds, repeat, weekday) {
  const start = new Date(now);
  for (let offset = 0; offset <= 7; offset++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset, 12);
    if (!scheduled(day, repeat, weekday)) continue;
    const when = onDate(day, seconds);
    if (when > now) return when;
  }
  return null;
}

export function occurrenceOn(item, day) {
  const due = dueAt(item);
  const start = onDate(day, 0);
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  if (due >= end) return null;
  if (due >= start) return due;
  if (!scheduled(day, repeatOf(item), new Date(item.when).getDay())) return null;
  return onDate(day, item.seconds ?? wallTime(item.when));
}

export function reminderDraft(input, now = Date.now()) {
  const phrase = input.trim().replace(/^astral[ ,]+/i, '');
  if (/^(?:open |show )?reminders$|^remind me$|^new reminder$/i.test(phrase)) return {};
  const delay = phrase.match(/^remind me in ([1-9]\d{0,3}) (min(?:ute)?s?|hours?)(?: (?:and )?(\d{1,2}) min(?:ute)?s?)? (?:to )?(.+)$/i);
  if (delay) {
    const hours = /^h/i.test(delay[2]);
    if (delay[3] && (!hours || Number(delay[3]) > 59)) return null;
    const mins = Number(delay[1]) * (hours ? 60 : 1) + Number(delay[3] ?? 0);
    if (mins > 10080 || /^(?:to$|(?:and )?\d+\s+(?:min(?:ute)?s?|hours?)\b)/i.test(delay[4])) return null;
    return { text: delay[4], when: Math.ceil(now / 1000) * 1000 + mins * minute };
  }
  const clock = phrase.match(/^remind me (?:(tomorrow|daily|weekdays|every [a-z]+) )?at ([01]?\d|2[0-3]):([0-5]\d) (?:to )?(.+)$/i);
  if (!clock || /^to$/i.test(clock[4])) return null;
  const mode = clock[1]?.toLowerCase();
  const day = weekdays.indexOf(mode?.slice(6));
  if (mode?.startsWith('every ') && day < 0 && mode !== 'every weekday') return null;
  const repeat = day >= 0 ? 'weekly' : ['every weekday', 'weekdays'].includes(mode) ? 'weekdays' :
    mode === 'daily' ? 'daily' : 'once';
  const seconds = +clock[2] * 3600 + +clock[3] * 60;
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const when = mode === 'tomorrow' ? onDate(tomorrow, seconds) :
    nextTime(now, seconds, repeat === 'once' ? 'daily' : repeat, day);
  return { text: clock[4], when, repeat, daily: repeat === 'daily' };
}

const validWhen = ms => Number.isSafeInteger(ms) && ms > 0 && ms < 253402300800000;
const validText = text => typeof text === 'string' && text.trim().length > 0 && text.length <= 120;
export const dueAt = item => item.snoozedUntil || item.when;

export function createAgenda(raw, now = Date.now) {
  let records;
  try { records = JSON.parse(raw); } catch { /* Start empty when no usable data exists. */ }
  const items = new Map();
  let serial = 0;
  let previous;
  for (const value of Array.isArray(records) ? records : []) {
    if (items.size === maxReminders) break;
    if (!validText(value?.text) || !validWhen(value.when)) continue;
    const id = ++serial;
    const snoozedUntil = validWhen(value.snoozedUntil) && value.snoozedUntil > value.when ? value.snoozedUntil : null;
    const seconds = Number.isInteger(value.seconds) && value.seconds >= 0 && value.seconds < 86400 ?
      value.seconds : wallTime(value.when);
    items.set(id, { id, text: value.text.trim(), when: value.when, repeat: repeatOf(value), seconds, snoozedUntil });
  }
  const sorted = () => [...items.values()].sort((a, b) => dueAt(a) - dueAt(b));
  function replace(id, item) {
    previous = { id, before: items.get(id) };
    if (item) items.set(id, item);
    else items.delete(id);
    return true;
  }
  return {
    list: () => sorted().map(item => ({ ...item })),
    due: () => sorted().filter(item => dueAt(item) <= now()).map(item => ({ ...item })),
    get canUndo() { return Boolean(previous); },
    save(draft, id = null) {
      const { text, when } = draft;
      const repeat = repeatOf(draft);
      if (draft.repeat !== undefined && !repeats.includes(draft.repeat)) return false;
      if (repeat === 'weekdays' && !isWeekday(new Date(when))) return false;
      if (!validText(text) || !validWhen(when) || when <= now()) return false;
      if (id === null) {
        if (items.size >= maxReminders) return false;
        id = ++serial;
      } else if (!items.has(id)) return false;
      return replace(id, { id, text: text.trim(), when, repeat, seconds: wallTime(when), snoozedUntil: null });
    },
    snooze(id) {
      const item = items.get(id);
      if (!item || dueAt(item) > now()) return false;
      return replace(id, { ...item, snoozedUntil: now() + 5 * minute });
    },
    complete(id) {
      const item = items.get(id);
      if (!item || dueAt(item) > now()) return false;
      if (item.repeat === 'once') return replace(id);
      const next = nextTime(now(), item.seconds, item.repeat, new Date(item.when).getDay());
      if (!validWhen(next)) return false;
      return replace(id, { ...item, when: next, snoozedUntil: null });
    },
    remove: id => items.has(id) && replace(id),
    undo() {
      if (!previous) return false;
      const { id, before } = previous;
      if (before) items.set(id, before);
      else items.delete(id);
      previous = null;
      return true;
    }
  };
}
