import { spaces } from './dashboard.mjs';

export const taskLimit = 40;
export const noteLimit = 4000;

export function readPlan(raw) {
  let value;
  try { value = JSON.parse(raw); } catch { /* Treat corrupt storage like an empty plan. */ }
  return {
    note: typeof value?.note === 'string' ? value.note.slice(0, noteLimit) : '',
    tasks: Array.isArray(value?.tasks) ? value.tasks
      .filter(task => typeof task?.text === 'string' && task.text.trim())
      .slice(0, taskLimit)
      .map(task => ({ text: task.text.trim().slice(0, 120), done: task.done === true })) : []
  };
}

export function createPlanner(storage) {
  const plans = new Map(spaces.map(name => [name, readPlan(storage.load('plan-' + name))]));
  function get(name) {
    if (!plans.has(name)) throw new RangeError('workspace');
    return plans.get(name);
  }
  function save(name, value) {
    get(name);
    const plan = readPlan(JSON.stringify(value));
    plans.set(name, plan);
    return storage.save('plan-' + name, plan);
  }
  return { get, save, draft: name => readPlan(JSON.stringify(get(name))) };
}

export function addTask(plan, text) {
  const label = text.trim();
  if (!label || label.length > 120 || plan.tasks.length >= taskLimit) return false;
  plan.tasks.push({ text: label, done: false });
  return true;
}

export function summary(plan) {
  const open = plan.tasks.filter(task => !task.done);
  return {
    done: plan.tasks.length - open.length,
    count: plan.tasks.length,
    next: open[0]?.text,
    snippet: plan.note.trim().split('\n')[0]
  };
}

export function mountPlanner({ $, workspace, storage, openPanel, log, show }) {
  const planner = createPlanner(storage);
  const panel = $('#planner');
  const input = $('#task-input');
  const note = $('#plan-note');
  const list = $('#task-list');
  const feedback = $('#plan-feedback');
  let draft, removed, name;

  function display() {
    const data = summary(planner.get(workspace.name));
    $('#plan-name').textContent = workspace.name + ' plan';
    $('#plan-progress').max = data.count || 1;
    $('#plan-progress').value = data.done;
    $('#plan-stats').textContent = data.count ? data.done + ' of ' + data.count + ' done' : 'No tasks yet';
    $('#next-action').textContent = data.next || (data.count ? 'All tasks complete' : 'Add your first task');
    $('#plan-preview').textContent = data.snippet || 'Write a workspace note';
    $('#finish-next').hidden = !data.next;
    $('#plan-link').textContent = data.count || data.snippet ? 'Edit plan' : 'Create plan';
  }

  function store(data) {
    if (!planner.save(workspace.name, data)) show('Storage unavailable. Plan kept in this window only.');
    display();
  }
  $('#finish-next').addEventListener('click', () => {
    const updated = planner.draft(workspace.name);
    const task = updated.tasks.find(item => !item.done);
    if (!task) return;
    task.done = true;
    store(updated);
    log('Task completed');
    if ($('#finish-next').hidden) $('#plan-link').focus();
  });

  function action(text, label, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.textContent = text;
    button.addEventListener('click', onClick);
    return button;
  }
  function drawTasks(focusIndex) {
    list.replaceChildren();
    $('#undo-task').hidden = !removed;
    $('#task-count').textContent = draft.tasks.length + ' / ' + taskLimit;
    for (const [index, task] of draft.tasks.entries()) {
      const row = document.createElement('li');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = task.done;
      check.setAttribute('aria-label', 'Complete task ' + (index + 1));
      check.addEventListener('change', () => { task.done = check.checked; });
      const text = document.createElement('input');
      text.type = 'text';
      text.value = task.text;
      text.maxLength = 120;
      text.setAttribute('aria-label', 'Task ' + (index + 1));
      text.addEventListener('input', () => { task.text = text.value; });
      const first = action('↑', 'Move task ' + (index + 1) + ' to top', () => {
        draft.tasks.splice(index, 1);
        draft.tasks.unshift(task);
        drawTasks(0);
      });
      first.disabled = !index;
      const remove = action('×', 'Remove task ' + (index + 1), () => {
        removed = { index, task };
        draft.tasks.splice(index, 1);
        drawTasks(Math.min(index, draft.tasks.length - 1));
        if (!draft.tasks.length) input.focus();
      });
      row.append(check, text, first, remove);
      list.append(row);
      if (index === focusIndex) text.focus();
    }
  }
  function append() {
    if (!addTask(draft, input.value)) {
      feedback.textContent = draft.tasks.length >= taskLimit ? 'This plan has 40 tasks. Remove one to add another.' : 'Enter a task first.';
      input.focus();
      return false;
    }
    input.value = '';
    feedback.textContent = '';
    drawTasks();
    list.scrollTop = list.scrollHeight;
    input.focus();
    return true;
  }
  $('#undo-task').addEventListener('click', () => {
    if (!removed) return;
    if (draft.tasks.length >= taskLimit) {
      feedback.textContent = 'Remove a task before restoring this one.';
      return;
    }
    const { index, task } = removed;
    removed = null;
    draft.tasks.splice(index, 0, task);
    drawTasks(index);
  });
  $('#add-task').addEventListener('click', append);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); append(); }
  });
  function countNote() { $('#note-count').textContent = note.value.length + ' / ' + noteLimit; }
  note.addEventListener('input', countNote);
  $('#save-plan').addEventListener('click', () => {
    if (input.value.trim() && !append()) return;
    const empty = draft.tasks.findIndex(task => !task.text.trim());
    if (empty >= 0) {
      feedback.textContent = 'Fill in the empty task or remove it.';
      drawTasks(empty);
      return;
    }
    draft.note = note.value;
    store(draft);
    log(name + ' plan updated');
    panel.close();
    showPlan(true);
  });
  panel.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      $('#save-plan').click();
    }
  });
  panel.addEventListener('close', () => {
    if (panel.open) return;
    draft = removed = null;
    input.value = note.value = '';
    list.replaceChildren();
  });
  function edit({ task = '', line = '', match } = {}) {
    name = workspace.name;
    draft = planner.draft(name);
    removed = null;
    $('#planner-title').textContent = name + ' plan';
    input.value = task;
    note.value = draft.note;
    feedback.textContent = '';
    if (line) {
      const next = [draft.note, line].filter(Boolean).join('\n');
      if (next.length <= noteLimit) note.value = next;
      else feedback.textContent = 'Note is full. New line was not added.';
    }
    countNote();
    drawTasks();
    openPanel('planner');
    if (match?.name === name) {
      const field = match.kind === 'note' ? note : list.children[match.index]?.querySelector('input[type=text]');
      if (field) {
        field.focus();
        field.setSelectionRange(match.start, match.end);
        field.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
    (line ? note : input).focus();
  }
  function showPlan(active) {
    $('#plan-card').hidden = !active;
    $('#log-card').hidden = active;
    $('#tab-plan').setAttribute('aria-pressed', String(active));
    $('#tab-log').setAttribute('aria-pressed', String(!active));
  }
  $('#tab-plan').addEventListener('click', () => showPlan(true));
  $('#tab-log').addEventListener('click', () => showPlan(false));
  for (const id of ['#plan-link', '#next-action', '#plan-preview', '#edit-plan']) {
    $(id).addEventListener('click', () => edit());
  }
  return {
    edit, display, copy: planner.draft,
    current: () => summary(planner.get(workspace.name)),
    openTasks: () => planner.get(workspace.name).tasks.filter(task => !task.done).map(task => task.text)
  };
}
