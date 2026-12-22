import { answerFor } from './answers.mjs';
import { briefing } from './assistant.mjs';
import { eventsOn } from './calendar.mjs';
import { dueAt } from './reminders.mjs';

const tidy = text => text.trim().replace(/^astral[ ,]+/i, '').toLowerCase().replace(/’/g, "'")
  .replace(/\s+/g, ' ').replace(/[?!.]+$/, '');
const topics = [
  ['next', /^(?:what(?:'s| is) next|what should i (?:do|work on)(?: next)?|what(?:'s| is) my next task|what do i have left)$/],
  ['tasks', /^(?:(?:show|list|read) (?:my )?(?:open )?tasks|what are my tasks|how many tasks (?:are left|do i have))$/],
  ['timer', /^(?:how (?:much time|long) (?:is left|do i have left)|when (?:will|does) (?:my |the )?timer (?:end|finish)|timer status)$/],
  ['goal', /^(?:how (?:much|long) (?:have i focused|did i focus)(?: today)?|how am i doing(?: today)?|what(?:'s| is) my (?:daily )?goal|how close am i to my goal)$/],
  ['week', /^(?:how (?:did i do|much did i focus|am i doing) this week|how much have i focused this week|weekly (?:progress|summary)|last seven days)$/],
  ['due', /^(?:what(?:'s| is) due(?: now)?|what (?:reminders )?(?:is|are) overdue|any overdue reminders)$/],
  ['upcoming', /^(?:what(?:'s| is) my next reminder|when is my next reminder|what reminders do i have|what(?:'s| is) coming up)$/],
  ['pc', /^(?:how (?:is|are) (?:my |the )?(?:pc|computer|cpu|memory|system)(?: doing)?|how much (?:memory|ram) am i using|what(?:'s| is) my cpu usage)$/],
  ['overview', /^(?:brief me|give me a briefing|give me an update|morning briefing|catch me up)$/],
  ['help', /^(?:what can (?:you do|i ask)|what can i say|who are you|hello|hi|hey|help)$/]
];

export function questionTopic(text, previous = '') {
  const match = tidy(text);
  if (['my schedule', 'my calendar'].includes(match)) return 'today';
  const day = match.match(/^(?:what(?:'s| is) on my (?:calendar|schedule|agenda)|what do i have (?:planned|scheduled)|what reminders do i have|what(?:'s| is) happening|what do i have)(?: (today|tomorrow))?$/);
  if (day && match !== 'what reminders do i have') return day[1] ?? 'today';
  const followUp = match.match(/^(?:(?:and|how about|what about) )?(today|tomorrow|this week)$/);
  if (followUp && previous) {
    const focus = ['week','goal'].includes(previous);
    if (followUp[1] === 'today') return focus ? 'goal' : 'today';
    if (followUp[1] === 'tomorrow') return 'tomorrow';
    if (focus) return 'week';
  }
  return topics.find(([, pattern]) => pattern.test(match))?.[0] ?? null;
}

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const shortDate = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
const minutes = n => count(n, 'minute');
const reply = (topic, body, action, prompts = []) => ({ topic, body, action, prompts });
function asList(items) {
  const lines = items.slice(0, 3).map(item => '• ' + item);
  if (items.length > 3) lines.push('Plus ' + (items.length - 3) + ' more.');
  return lines.length ? '\n' + lines.join('\n') : '';
}

export function respond(text, data, previous = '') {
  const { time, timer, space, plan, days, series, goal, reminders, resources } = data;
  const query = text.trim().replace(/^astral[ ,]+/i, '');
  const follow = previous === 'city' && query.match(/^(?:and in|what about|how about) (?:in )?(.+)$/i);
  const result = answerFor(follow ? 'time in ' + follow[1] : query, time);
  if (result?.zone) return reply('city', result.query + ' · ' + result.result, 'clocks', ['And in Tokyo?', 'And in London?']);
  if (result?.result) return reply('calculation', result.result);
  if (result?.error) return reply('error', result.error);
  const topic = questionTopic(query, previous);
  const today = days.at(-1).minutes;
  switch (topic) {
    case 'overview':
      return reply(topic, briefing({ time, timer, space, plan, series, goal, minutesToday: today }),
        'plan', ['What is due?', 'How did I do this week?']);
    case 'next':
    case 'tasks': {
      const tasks = data.openTasks;
      const body = !plan.count ? 'Your ' + space + ' plan is empty. Add a task to get started.' :
        !tasks.length ? 'You’ve finished all ' + count(plan.count, 'task') + ' in ' + space + '.' :
        topic === 'next' ? 'Up next in ' + space + '\n' + tasks[0] :
        count(tasks.length, 'open task') + ' in ' + space + asList(tasks);
      return reply(topic, body, 'plan', ['Show my tasks', 'How much time is left?']);
    }
    case 'timer': {
      const label = series ? (series.phase === 'work' ? 'Focus round ' : 'Break after round ') +
          series.round + ' of ' + series.total : 'Focus timer';
      const seconds = Math.ceil(timer.remaining / 1000);
      const left = Math.floor(seconds / 60) + ' min ' + seconds % 60 + ' sec';
      const end = new Date(+time + timer.remaining);
      const endTime = clock.format(end) + (end.toDateString() === time.toDateString() ? '' : ' tomorrow');
      const status = timer.running ? left + ' left. Ends at ' + endTime + '.' : !seconds ? 'Complete.' :
        timer.remaining < timer.minutes * 60000 ? 'Paused with ' + left + ' left.' : 'Ready for ' + minutes(timer.minutes) + '.';
      return reply(topic, label + '\n' + status, series ? 'rounds' : 'history', ['How am I doing today?']);
    }
    case 'goal': {
      const progress = !goal ? 'You can set a daily goal in Focus history.' :
        goal <= today ? 'You reached your goal of ' + minutes(goal) + '.' : minutes(goal - today) + ' to your goal of ' + minutes(goal) + '.';
      return reply(topic, minutes(today) + ' of focus today. ' + progress, 'history', ['What about this week?']);
    }
    case 'week': {
      const total = days.reduce((sum, day) => sum + day.minutes, 0);
      const best = days.reduce((a, b) => a.minutes > b.minutes ? a : b);
      const sessions = days.reduce((sum, day) => sum + day.count, 0);
      return reply(topic, total ? minutes(total) + ' across ' + count(sessions, 'session') +
        ' in the last seven days. Your best day was ' + best.label + ' with ' + minutes(best.minutes) + '.' :
        'No completed focus sessions in the last seven days.', 'history', ['And today?']);
    }
    case 'due':
    case 'upcoming': {
      const due = topic === 'due';
      const items = reminders.filter(item => due ? dueAt(item) <= +time : dueAt(item) > +time);
      const title = due ? ' due now' : ' coming up';
      return reply(topic, (items.length ? count(items.length, 'reminder') : 'No reminders') + title + '.' +
        asList(items.map(item => shortDate.format(dueAt(item)) + ' ' + clock.format(dueAt(item)) + ' · ' + item.text)),
        'reminders', [due ? 'What’s coming up?' : 'What’s due?', 'What about tomorrow?']);
    }
    case 'today':
    case 'tomorrow': {
      const date = new Date(time.getFullYear(), time.getMonth(), time.getDate() + (topic === 'tomorrow' ? 1 : 0), 12);
      const items = eventsOn(reminders, date, +time);
      const label = items.length ? count(items.length, 'reminder') : 'No scheduled reminders';
      return reply(topic, shortDate.format(date) + ' · ' + label +
        asList(items.map(item => clock.format(item.when) + (item.projected ? ' · Repeat' : item.due ? ' · Due' : '') + ' · ' + item.text)),
        'calendar', [topic === 'today' ? 'What about tomorrow?' : 'And today?', 'What’s due?']);
    }
    case 'pc':
      return reply(topic, resources.length ? resources.map(([label, value]) => label + ' · ' + value).join('\n') :
        'No Windows readings available yet. On desktop, wait a few seconds for the first sample.', 'status');
    default:
      if (/^(?:time|what time is it)\??$/i.test(query))
        return reply('time', shortDate.format(time) + ' · ' + clock.format(time), 'clocks');
      return reply('help', (topic ? 'I’m Astral. ' : 'I couldn’t match that question. ') +
        'I can check your plan, schedule, timer, focus history and PC readings. I can also calculate, convert units or check a city’s time.',
        'commands', ['What’s next?', 'Time in Tokyo', '8 GiB to MiB']);
  }
}
