export const maxReminders = 32;
const minute = 60_000;
const pad = value => String(value).padStart(2, '0');

export function inputTime(ms) {
  const d = new Date(ms);
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-') +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + (d.getSeconds() ? ':' + pad(d.getSeconds()) : '');
}

// Preserve local clock time across midnight and daylight-saving transitions.
function atTime(now, hour, minutes, tomorrow) {
  const date = new Date(now);
  if (tomorrow) date.setDate(date.getDate() + 1);
  date.setHours(hour, minutes, 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 1);
  return date.getTime();
}

export function reminderDraft(input, now = Date.now()) {
  const phrase = input.trim().replace(/^astral[ ,]+/i, '');
  if (/^(?:open |show )?reminders$|^remind me$|^new reminder$/i.test(phrase)) return {};
  const delay = phrase.match(/^remind me in ([1-9]\d{0,3}) (min(?:ute)?s?|hours?) (?:to )?(.+)$/i);
  if (delay) {
    const mins = Number(delay[1]) * (/^h/i.test(delay[2]) ? 60 : 1);
    if (mins > 10080 || /^(?:to$|\d+\s+(?:min(?:ute)?s?|hours?)\b)/i.test(delay[3])) return null;
    return { text: delay[3], when: Math.ceil(now / 1000) * 1000 + mins * minute };
  }
  const clock = phrase.match(/^remind me (?:(tomorrow|daily) )?at ([01]?\d|2[0-3]):([0-5]\d) (?:to )?(.+)$/i);
  if (!clock || /^to$/i.test(clock[4])) return null;
  const mode = clock[1]?.toLowerCase();
  return { text: clock[4], when: atTime(now, +clock[2], +clock[3], mode === 'tomorrow'), daily: mode === 'daily' };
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
    items.set(id, { id, text: value.text.trim(), when: value.when, daily: value.daily === true, snoozedUntil });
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
    save({ text, when, daily }, id = null) {
      if (!validText(text) || !validWhen(when) || when <= now()) return false;
      if (id === null) {
        if (items.size >= maxReminders) return false;
        id = ++serial;
      } else if (!items.has(id)) return false;
      return replace(id, { id, text: text.trim(), when, daily: daily === true, snoozedUntil: null });
    },
    snooze(id) {
      const item = items.get(id);
      if (!item || dueAt(item) > now()) return false;
      return replace(id, { ...item, snoozedUntil: now() + 5 * minute });
    },
    complete(id) {
      const item = items.get(id);
      if (!item || dueAt(item) > now()) return false;
      if (!item.daily) return replace(id);
      const original = new Date(item.when);
      const next = atTime(now(), original.getHours(), original.getMinutes(), false);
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
