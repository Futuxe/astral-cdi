import { respond } from './questions.mjs';

export function mountConversation({ $, all, openPanel, snapshot, readDraft, log, destinations }) {
  const panel = $('#assistant');
  const field = $('#ask-query');
  const thread = $('#ask-thread');
  const suggestions = $('#ask-prompts');
  const clear = $('#ask-clear');
  const intro = $('#ask-intro');
  const links = {
    plan: 'Edit plan', history: 'Focus history', rounds: 'Focus rounds', calendar: 'Calendar',
    status: 'System status', reminders: 'Reminders', clocks: 'World clocks', commands: 'Commands'
  };
  const prompts = ['What’s next?', 'My schedule', 'Weekly summary', 'How is my PC?'];
  let lastTopic;
  function button(label, fn) {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.addEventListener('click', fn);
    return node;
  }
  function suggest(list) {
    suggestions.replaceChildren();
    for (const prompt of list) suggestions.append(button(prompt, () => ask(prompt)));
  }
  function reset() {
    field.value = '';
    lastTopic = null;
    thread.replaceChildren();
    intro.hidden = false;
    clear.hidden = true;
    suggest(prompts);
  }
  function ask(value) {
    const query = value.trim();
    if (!query || query.length > 80) return;
    const answer = respond(query, snapshot(), lastTopic);
    lastTopic = answer.topic;
    intro.hidden = true;
    clear.hidden = false;
    const turn = document.createElement('article');
    const question = document.createElement('p');
    question.className = 'ask-user';
    question.textContent = query;
    const body = document.createElement('p');
    body.className = 'ask-reply';
    body.textContent = answer.body;
    const actions = document.createElement('div');
    actions.className = 'ask-links';
    if (Object.hasOwn(links, answer.action)) {
      actions.append(button(links[answer.action], () => destinations[answer.action]()));
    }
    actions.append(button('Read aloud', () => readDraft(answer.body.slice(0, 600))));
    turn.append(question, body, actions);
    if (thread.childElementCount >= 8) thread.firstElementChild.remove();
    thread.append(turn);
    suggest(answer.prompts.length ? answer.prompts : prompts);
    if (field.value.trim() === query) field.value = '';
    field.focus();
    thread.scrollTop = thread.scrollHeight;
  }
  function open(question) {
    $('#ask-space').textContent = snapshot().space;
    openPanel('assistant');
    if (question) ask(question);
    field.focus();
    thread.scrollTop = thread.scrollHeight;
    log('Local assistant opened');
  }
  $('#ask-submit').addEventListener('click', () => ask(field.value));
  field.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      ask(field.value);
    }
  });
  for (const el of all('[data-ask]')) el.addEventListener('click', () => open());
  clear.addEventListener('click', () => { reset(); field.focus(); log('Assistant conversation cleared'); });
  panel.addEventListener('close', () => { if (!panel.open) field.value = ''; });
  reset();
  return { open, reset };
}
