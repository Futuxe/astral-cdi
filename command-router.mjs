import { questionTopic } from './questions.mjs';
import { answerFor } from './answers.mjs';
import { reminderDraft } from './reminders.mjs';
import { interpret } from './assistant.mjs';

const workspaces = new Map([['focus', 'Focus'], ['studio', 'Studio'], ['rest', 'Rest'], ['notes', 'Notes']]);
const layouts = new Map([['tiled', 'Tiled'], ['floating', 'Floating']]);

export function parseCommand(input) {
  if (typeof input !== 'string' || input.length > 80) return { ok: false, error: 'invalid_input' };
  const answer = answerFor(input.trim().replace(/^astral[ ,]+/i, ''));
  if (answer?.result) return { ok: true, action: 'answer', value: answer };
  if (answer?.error) return { ok: false, error: 'invalid_answer', message: answer.error };
  const reminder = reminderDraft(input);
  if (reminder) return { ok: true, action: 'reminders', value: reminder };
  const draft = input.trim().match(/^(?:astral[, ]+)?(task|note)\s+(.+)$/i);
  if (draft) return { ok: true, action: 'plan', value: { [draft[1].toLowerCase() === 'task' ? 'task' : 'line']: draft[2] } };
  const intent = interpret(input);
  if (intent.action) return { ok: true, ...intent };
  const { command } = intent;
  if (['briefing', 'brief me', 'give me a briefing'].includes(command)) return { ok: true, action: 'briefing' };
  if (['ask', 'ask astral', 'assistant', 'open assistant', 'open chat'].includes(command)) return { ok: true, action: 'ask' };
  if (['all plans', 'search plans', 'find'].includes(command)) return { ok: true, action: 'find' };
  const find = input.trim().replace(/^astral[ ,]+/i, '').match(/^find\s+(.+)$/i);
  if (find) return { ok: true, action: 'find', value: find[1] };
  const question = input.trim().replace(/^astral[ ,]+/i, '').match(/^ask (?:astral )?(.+)$/i);
  if (question) return { ok: true, action: 'ask', value: question[1] };
  if (command !== 'help' && questionTopic(command)) return { ok: true, action: 'ask', value: input.trim() };
  if (['calendar', 'open calendar', 'agenda', 'show calendar'].includes(command)) return { ok: true, action: 'calendar' };
  if (['world clocks', 'open world clocks', 'world clock', 'clocks'].includes(command)) return { ok: true, action: 'clocks' };
  if (['focus sounds', 'sounds', 'open sounds', 'soundscape'].includes(command)) return { ok: true, action: 'sound' };
  if (['stop sound', 'stop sounds'].includes(command)) return { ok: true, action: 'stopSound' };
  if (['fullscreen', 'full screen', 'enter fullscreen'].includes(command)) return { ok: true, action: 'fullscreen', value: true };
  if (['exit fullscreen', 'exit full screen'].includes(command)) return { ok: true, action: 'fullscreen', value: false };
  if (['mini timer', 'mini mode', 'compact timer', 'open mini timer'].includes(command)) return { ok: true, action: 'mini' };
  if (['apps', 'open apps', 'windows apps'].includes(command)) return { ok: true, action: 'apps' };
  const app = command.match(/^(?:open |launch )?(calculator|paint|notepad)$/);
  if (app) return { ok: true, action: 'apps', value: app[1] };
  if (['arrange', 'arrange panels', 'edit layout'].includes(command)) return { ok: true, action: 'arrange' };
  if (['help', 'shortcuts', 'keyboard shortcuts'].includes(command)) return { ok: true, action: 'shortcuts' };
  if (['plan', 'open plan', 'tasks', 'notes'].includes(command)) return { ok: true, action: 'plan' };
  if (command === 'open dashboard') return { ok: true, action: 'dashboard' };
  if (command === 'open projects') return { ok: true, action: 'projects' };
  if (command === 'open activity') return { ok: true, action: 'activity' };
  if (command === 'open settings') return { ok: true, action: 'settings' };
  if (['focus view', 'open focus view', 'quiet mode'].includes(command)) return { ok: true, action: 'quiet' };
  if (['focus rounds', 'rounds', 'pomodoro'].includes(command)) return { ok: true, action: 'rounds' };
  if (['focus history', 'timer history', 'custom timer'].includes(command)) return { ok: true, action: 'history' };
  const timer = command.match(/^timer (start|pause|reset)$/);
  if (timer) return { ok: true, action: 'timer', value: timer[1] };
  const workspace = command.match(/^workspace (focus|studio|rest|notes)$/);
  if (workspace) return { ok: true, action: 'workspace', value: workspaces.get(workspace[1]) };
  const layout = command.match(/^layout (tiled|floating)$/);
  if (layout) return { ok: true, action: 'layout', value: layouts.get(layout[1]) };
  if (command === 'scan projects') return { ok: true, action: 'scanProjects' };
  return { ok: false, error: 'not_allowlisted' };
}

export function dispatchCommand(input, handlers) {
  const parsed = parseCommand(input);
  if (!parsed.ok) return parsed;
  const handler = handlers?.[parsed.action];
  if (typeof handler !== 'function') return { ok: false, error: 'handler_unavailable' };
  try {
    handler(parsed.value);
    return parsed;
  } catch {
    return { ok: false, error: 'handler_failed' };
  }
}
