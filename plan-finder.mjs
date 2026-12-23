import { spaces } from './dashboard.mjs';

// Each workspace contributes up to 40 tasks and one note. Return text ranges
// in the original UTF-16 string so the editor can select the exact match.
function match(text, terms) {
  const lower = text.toLowerCase();
  if (!terms.every(term => lower.includes(term))) return null;
  const start = terms.length ? lower.indexOf(terms[0]) : 0;
  const end = start + (terms[0]?.length ?? 0);
  const from = Math.max(0, start - 34);
  const to = from + 140;
  const label = (from ? '…' : '') + text.slice(from, to).replace(/\s+/g, ' ').trim() + (text.length > to ? '…' : '');
  return { start, end, label };
}

export function searchPlans(plans, input, filter = 'all', space = 'all') {
  const terms = input.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = [];
  for (const { name, tasks, note } of plans) {
    if (space !== 'all' && name !== space) continue;
    for (const [index, task] of tasks.entries()) {
      const kind = task.done ? 'done' : 'open';
      if (filter !== 'all' && filter !== kind) continue;
      const hit = match(task.text, terms);
      if (hit) matches.push({ name, kind, index, text: task.text, ...hit });
    }
    if (note.trim() && (filter === 'all' || filter === 'note')) {
      const hit = match(note, terms);
      if (hit) matches.push({ name, kind: 'note', ...hit });
    }
  }
  const rank = { open: 0, note: 1, done: 2 };
  return matches.sort((a, b) => rank[a.kind] - rank[b.kind] || a.start - b.start);
}

export function mountFinder({ $, planner, reminders, openPanel, selectWorkspace, log }) {
  const panel = $('#finder');
  const results = $('#find-results');
  const query = $('#find-query');
  const kind = $('#find-kind');
  const scope = $('#find-space');
  const more = $('#find-more');
  const summaries = $('#find-summary');
  let plans = [], limit;
  const labels = { open: 'Open task', done: 'Completed', note: 'Note' };

  function drawSummary() {
    summaries.replaceChildren();
    for (const plan of plans) {
      const button = document.createElement('button');
      const name = document.createElement('span');
      const count = document.createElement('strong');
      const bar = document.createElement('progress');
      const done = plan.tasks.filter(task => task.done).length;
      name.textContent = plan.name;
      count.textContent = done + ' / ' + plan.tasks.length;
      bar.max = plan.tasks.length || 1;
      bar.value = done;
      bar.setAttribute('aria-label', plan.name + ' tasks completed');
      button.append(name, count, bar);
      button.setAttribute('aria-pressed', String(scope.value === plan.name));
      button.title = 'Filter by ' + plan.name;
      button.addEventListener('click', () => {
        scope.value = scope.value === plan.name ? 'all' : plan.name;
        refresh();
        query.focus();
      });
      summaries.append(button);
    }
  }

  function draw(page = false) {
    const matches = searchPlans(plans, query.value, kind.value, scope.value);
    const previous = results.childElementCount;
    results.replaceChildren();
    for (const item of matches.slice(0, limit)) {
      const row = document.createElement('li');
      const jump = document.createElement('button');
      const meta = document.createElement('small');
      const title = document.createElement('span');
      meta.textContent = item.name + ' · ' + labels[item.kind];
      title.textContent = item.label;
      jump.append(meta, title);
      jump.className = 'find-jump';
      jump.addEventListener('click', () => {
        selectWorkspace(item.name);
        planner.edit({ match: item });
      });
      row.append(jump);
      if (item.kind === 'open') {
        const remind = document.createElement('button');
        remind.className = 'find-remind';
        remind.textContent = 'Remind';
        remind.setAttribute('aria-label', 'Draft a reminder for ' + item.label);
        remind.addEventListener('click', () => reminders.open({ text: item.text }));
        row.append(remind);
      }
      results.append(row);
    }
    const n = matches.length;
    more.hidden = limit >= n;
    $('#find-feedback').textContent = n ?
      (limit < n ? 'Showing ' + limit + ' of ' : '') + n + (n === 1 ? ' result' : ' results') :
      'No matches. Change a filter or try a shorter search.';
    if (!page) results.scrollTop = 0;
    else results.children[previous]?.firstElementChild.focus();
  }
  function refresh() {
    limit = 30;
    drawSummary();
    draw();
  }
  function open(text = '') {
    plans = spaces.map(name => ({ name, ...planner.copy(name) }));
    query.value = text;
    scope.value = kind.value = 'all';
    refresh();
    openPanel('finder');
    query.focus();
    log('Plan search opened');
  }

  $('#find-open').addEventListener('click', () => open());
  query.addEventListener('input', () => { limit = 30; draw(); });
  kind.addEventListener('change', refresh);
  scope.addEventListener('change', refresh);
  more.addEventListener('click', () => { limit += 30; draw(true); });
  query.addEventListener('keydown', event => {
    if (event.isComposing || !['Enter', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const first = results.firstElementChild?.firstElementChild;
    if (event.key === 'Enter') first?.click();
    else first?.focus();
  });
  results.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const row = event.target.closest('li');
    if (!row) return;
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
    if (next) next.firstElementChild.focus();
    else if (event.key === 'ArrowUp') query.focus();
    else if (!more.hidden) more.focus();
  });
  panel.addEventListener('close', () => {
    if (panel.open) return;
    plans = [];
    query.value = '';
    summaries.replaceChildren();
    results.replaceChildren();
  });
  return { open };
}
