// Desktop HUD device editor. Dialog lifetime is owned by AstralPage.
type Kind = 'door' | 'light' | 'fan' | 'sensor';
type Entry = { entity: string; kind: Kind; state: string; label: string; safety?: boolean };
type Link = Pick<Entry, 'entity' | 'kind' | 'state'> & { name: string; guard: string };
type Board = { revision: string; bridge: 'online' | 'offline' | 'error'; error: string; library: Entry[]; links: Link[] };
type Result = { ticket?: string; message: string; live?: boolean };
type Payload = Record<string, string | boolean>;

const paths = {
  blocks: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  door: 'M3 21h18M6 21V3h12v18M14 12h1',
  light: 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9z M9 20h6 M11 23h2',
  fan: 'M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M10 10Q4 -1 16 3L13 10 M14 12Q26 12 19 21L13 14 M11 14Q6 26 2 14L10 12',
  sensor: 'M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M8 8q-4 4 0 8 M16 8q4 4 0 8 M5 4q-8 8 0 16 M19 4q8 8 0 16',
  chip: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3',
  add: 'M5 12h14M12 5v14', close: 'M5 5l14 14M19 5 5 19',
  check: 'M4 13l5 5L20 6', refresh: 'M20 6v5h-5 M20 11a8 8 0 1 0-2 7',
  mic: 'M9 5a3 3 0 1 1 6 0v7a3 3 0 1 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3',
  reset: 'M4 4v6h6M4 10a8 8 0 1 1 2 8', arrow: 'M4 12h16M14 6l6 6-6 6',
  box: 'M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5M12 12v10',
  plug: 'M8 3v5M16 3v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v4',
};

function icon(name: keyof typeof paths, size = 18) {
  return `<svg width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

// All data from the PC, including names and HA attributes, is plain text.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const demo = (id: string) => id.startsWith('demo.');
const offline = (state: string) => ['unknown', 'unavailable'].includes(state);
const voice = (link: Link) => link.kind === 'door' ? 'close the ' + link.name :
  link.kind === 'sensor' ? 'check the ' + link.name :
  'turn ' + (link.state === 'on' ? 'off' : 'on') + ' the ' + link.name;

const guide = `<div class="db-guide"><strong>Connect a Raspberry Pi</strong>
  <p>Use a Pi running Home Assistant. Set these values in <code>~/.astral/cloud-keys.env</code> on this PC.</p>
  <code>ASTRAL_HA_URL=https://…<br>ASTRAL_HA_TOKEN=…</code>
  <p>Use a trusted HTTPS address and a dedicated long-lived access token. Restart Astral to discover devices.</p>
  <a href="https://github.com/Futuxe/astral-cdi/blob/astral-edition/docs/device-blocks.md" target="_blank" rel="noopener noreferrer">Setup &amp; door safety ↗</a></div>`;

export function mountDeviceBlocks(dialog: HTMLDialogElement, endpoint: string, headers: Record<string, string>) {
  let board: Board | undefined;
  let selected = '';
  let live = false;
  let editing = false;
  let proposal: Result | undefined;
  let busy = false;
  let disposed = false;
  let drag = '';
  let filter = '';
  const session = new AbortController();
  const el = <T extends HTMLElement = HTMLElement>(query: string) => dialog.querySelector<T>(query)!;
  dialog.innerHTML = `
    <div class="db-shell">
      <header>
        <span class="db-badge">${icon('blocks', 22)}</span><div><small>Astral &nbsp;/&nbsp; Control</small><h2 id="db-title">Device blocks</h2></div>
        <span class="db-bridge"></span>
        <button data-op="refresh" title="Refresh devices" aria-label="Refresh devices">${icon('refresh')}</button>
        <button data-op="exit" title="Close" aria-label="Close device blocks">${icon('close')}</button>
      </header>
      <div class="db-work">
        <aside>
          <h3>Device library</h3>
          <div class="db-tabs"><button data-op="sim">Simulator</button><button data-op="live">Live devices</button></div>
          <input type="search" aria-label="Search devices" placeholder="Search devices…" maxlength="60">
          <div class="db-list"></div>
        </aside>
        <main>
          <div class="db-bar"><small>Connections</small><span class="db-count"></span></div>
          <div class="db-scroll"><div class="db-map"></div></div>
          <div class="db-bottom"></div>
        </main>
        <section class="db-inspect" aria-label="Block inspector"></section>
      </div>
      <footer><i></i><span role="status" aria-live="polite">Reading devices…</span></footer>
    </div>`;
  dialog.showModal();
  const canvas = el('.db-map');
  const workspace = el('main');
  const inspector = el('.db-inspect');
  const search = el<HTMLInputElement>('input[type=search]');
  const note = (text: string, error = false) => {
    el('footer').classList.toggle('db-error', error);
    el('[role=status]').textContent = text;
  };

  function catalog() {
    if (!board) return;
    el('aside [data-op=sim]').setAttribute('aria-pressed', String(!live));
    el('aside [data-op=live]').setAttribute('aria-pressed', String(live));
    const entries = board.library.filter(d => demo(d.entity) !== live &&
      (d.label + ' ' + d.entity + ' ' + d.kind).toLowerCase().includes(filter));
    const linked = new Set(board.links.map(d => d.entity));
    const setup = live && board.bridge !== 'online';
    search.hidden = setup;
    el('.db-list').innerHTML = setup ? guide : entries.map(d => {
      const connected = linked.has(d.entity);
      return `<button data-op="pick" data-id="${esc(d.entity)}" draggable="${!connected}" title="${esc(d.entity)}"
          aria-pressed="${selected === d.entity}">
          <span class="db-symbol">${icon(d.kind, 20)}</span>
          <span><b>${esc(d.label)}</b><em>${connected ? 'Attached' : esc(d.state)}</em></span>
          ${icon(connected ? 'check' : 'add', 16)}
        </button>`;
    }).join('') || '<p>No matching devices.</p>';
  }

  // Draw from measured ports so long names, zoom and different numbers of blocks align.
  function wires() {
    const svg = canvas.querySelector('svg.db-wires');
    if (!svg || disposed) return;
    const rect = canvas.getBoundingClientRect();
    let lines = '';
    for (const to of canvas.querySelectorAll<HTMLElement>('[data-from]')) {
      const from = el('[data-node="' + to.dataset.from + '"]');
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
      const x = a.right - rect.x, y = a.top + a.height / 2 - rect.y;
      const endX = b.left - rect.x, endY = b.top + b.height / 2 - rect.y;
      const mid = (x + endX) / 2;
      lines += `<g class="${to.classList.contains('db-active') ? 'db-lit' : ''}">
        <path d="M${x},${y} C${mid},${y} ${mid},${endY} ${endX},${endY}"/>
        <circle cx="${x}" cy="${y}" r="3"/><circle cx="${endX}" cy="${endY}" r="3"/></g>`;
    }
    svg.innerHTML = lines;
  }
  const resize = new ResizeObserver(wires);
  resize.observe(canvas);

  function graph() {
    if (!board) return;
    const links = board.links;
    const groups = ['sim', 'live'].map(source => {
      const sim = source === 'sim';
      const devices = links.filter(d => demo(d.entity) === sim);
      if (!devices.length && (links.length || sim === live)) return '';
      return `<div class="db-group">
        <div class="db-node db-hub ${sim ? 'db-sim' : 'db-real'} ${devices.some(d => d.entity === selected) ? 'db-active' : ''}"
          data-node="${source}" data-from="core">${icon(sim ? 'box' : 'chip', 23)}
          <b>${sim ? 'Simulator' : 'Home Assistant'}</b><em>${sim ? 'Virtual' : board!.bridge}</em>
        </div>
        <div class="db-ends">${devices.map(d => `<button data-op="pick" data-id="${esc(d.entity)}"
            data-from="${source}" aria-pressed="${d.entity === selected}"
            class="db-node ${selected === d.entity ? 'db-active' : ''}">
            <span class="db-symbol">${icon(d.kind, 20)}</span>
            <span><b>${esc(d.name)}</b><em class="${offline(d.state) ? 'db-down' : ''}">${esc(d.state)}</em></span>
          </button>`).join('') || `<div class="db-ghost" data-from="${source}">${icon('add')}Drop a block</div>`}
        </div></div>`;
    }).join('');
    canvas.innerHTML = `<svg class="db-wires" aria-hidden="true"></svg>
      <div class="db-core db-node" data-node="core"><span class="db-orb"></span><b>Astral</b><em>Voice</em></div>
      <div class="db-groups">${groups}</div>`;
    el('.db-count').textContent = links.length + ' attached';
    el('.db-bottom').innerHTML = links.some(d => demo(d.entity))
      ? `<button data-op="reset">${icon('reset', 15)} Reset simulator</button>`
      : `<button data-op="demo">${icon('box', 16)} Load demo</button>`;
    wires();
  }

  function details() {
    if (!board) return;
    const link = board.links.find(d => d.entity === selected);
    const entry = board.library.find(d => d.entity === selected);
    const d = entry || link;
    if (!d) {
      inspector.innerHTML = `<h3>Block inspector</h3><div class="db-help">
        ${icon('plug', 32)}<strong>Connect a device</strong><p>Drag a device onto the map or select it in the library. Give it a name Astral can hear.</p>
        <button class="db-primary" data-op="demo">Try a demo ${icon('arrow', 16)}</button>
        <p>Try a virtual door and desk light without hardware.</p></div>`;
      return;
    }
    const sim = demo(selected);
    const head = `<div class="db-line"><small>${d.kind} block</small>
        <span class="db-chip ${sim ? 'db-sim' : 'db-real'}">${sim ? 'Simulated' : 'Live'}</span></div>
      <h3>${esc(link?.name || entry!.label)}</h3><code>${esc(selected)}</code>`;
    if (proposal) {
      inspector.scrollTop = 0;
      inspector.innerHTML = head + `<div class="db-question" role="alert">
        <strong>${esc(proposal.message)}</strong>
        <p>${sim ? 'Only the simulator will change.' : 'This will control real hardware.'}</p>
        <button type="button" class="db-primary" data-op="confirm">Confirm</button>
        <button type="button" data-op="cancel">Cancel</button></div>`;
      el('[data-op=cancel]').focus({ preventScroll: true });
    } else if (!link || editing) {
      const door = d.kind === 'door' && !sim;
      const guards = board.library.filter(s => s.safety);
      const initial = link?.name || entry!.label.replace(/[^a-zA-Z0-9 ]/g, ' ').trim().slice(0, 40);
      inspector.innerHTML = head + `<form>
        <label>Voice name<input required name="name" minlength="2" maxlength="40" autocomplete="off" value="${esc(initial)}"></label>
        ${door ? `<label>Door safety sensor<select name="guard" required>
          <option value="">Select a sensor</option>${guards.map(g =>
            `<option value="${esc(g.entity)}" ${link?.guard === g.entity ? 'selected' : ''}>${esc(g.label)} · ${esc(g.state)}</option>`).join('')}
        </select></label>
        <p>Requires a safety sensor reporting clear at least every 60 seconds.</p>
        <label class="db-consent"><input type="checkbox" name="protected" required>
          This door has independent obstruction protection and a physical stop. I tested both.</label>` : ''}
        <button type="submit" class="db-primary">${icon(link ? 'check' : 'add', 16)}${link ? 'Save block' : 'Attach block'}</button>
        <button type="button" data-op="back">Cancel</button></form>`;
    } else {
      const actions = link.kind === 'door' ? ['close', 'stop'] :
        link.kind === 'sensor' ? [] : ['on', 'off'];
      inspector.innerHTML = head + `<div class="db-state"><small>Last reading</small><strong>${esc(link.state)}</strong></div>
        <div class="db-buttons">${actions.map(a => `<button data-op="prepare" data-action="${a}"
          ${offline(link.state) || a === link.state || (a === 'close' && link.state !== 'open') ? 'disabled' : ''}>
          ${a === 'on' || a === 'off' ? 'Turn ' + a : a === 'stop' ? 'Stop' : 'Close'}</button>`).join('')}</div>
        <div class="db-speech"><small>${icon('mic', 14)} Try saying</small><p>“Astral, ${esc(voice(link))}.”</p></div>
        ${link.guard ? `<p>Guarded by <code>${esc(link.guard)}</code></p>` : ''}
        <div class="db-buttons">
          <button data-op="edit">Edit</button><button class="db-danger" data-op="detach">Detach</button>
        </div>`;
    }
  }

  function draw(scroll = false) {
    if (!board) return;
    if (!editing && !board.links.some(link => link.entity === selected)) {
      selected = board.links[0]?.entity || '';
    }
    const badge = el('.db-bridge');
    badge.textContent = board.bridge === 'online' ? 'Home Assistant online' :
      board.bridge === 'error' ? 'Bridge unavailable' : 'Simulator ready';
    badge.classList.toggle('db-down', board.bridge === 'error');
    catalog();
    graph();
    details();
    if (scroll) {
      canvas.querySelector('button.db-active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      inspector.scrollTop = 0;
      if (window.innerWidth <= 900) inspector.scrollIntoView({ block: 'nearest' });
    }
  }

  async function send(payload?: Payload) {
    const res = await fetch(endpoint, { method: payload ? 'POST' : 'GET', headers,
      cache: 'no-store', signal: session.signal, body: payload && JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Check the block settings.');
    return data;
  }

  async function run(payload?: Payload) {
    if (busy || disposed) return;
    busy = true;
    const before = document.activeElement;
    el('.db-work').inert = true;
    dialog.setAttribute('aria-busy', 'true');
    try {
      let result: Result | undefined;
      if (payload && board) {
        result = await send({ ...payload, revision: board.revision });
        if (disposed) return;
        proposal = result?.ticket ? result : undefined;
        if (proposal) {
          el('.db-work').inert = false;
          details();
          note('Review the device and action. The request expires in 30 seconds.');
          return;
        }
        if (payload.op === 'detach' || payload.op === 'demo') selected = '';
        if (payload.op === 'demo') live = false;
        editing = false;
      }
      board = await send();
      if (disposed || !board) return;
      if (!selected && board.links.length) live = !demo(board.links[0].entity);
      draw(Boolean(payload));
      note(result?.message || board.error || 'Select a device or drag it onto the map.', !result && !!board.error);
    } catch (error) {
      if (disposed) return;
      if (proposal) { proposal = undefined; details(); }
      note(error instanceof Error ? error.message : 'Refresh the board and try again.', true);
    } finally {
      busy = false;
      dialog.removeAttribute('aria-busy');
      el('.db-work').inert = false;
      if (!proposal && before instanceof HTMLElement) {
        const focus = before.isConnected ? before : canvas.querySelector<HTMLElement>('button.db-active');
        focus?.focus({ preventScroll: true });
      }
    }
  }

  function pick(id: string) {
    if (!board || busy || proposal) return;
    selected = id;
    live = !demo(id);
    editing = !board.links.some(d => d.entity === id);
    draw(true);
    if (editing) inspector.querySelector('input')?.focus({ preventScroll: true });
    else canvas.querySelector<HTMLElement>('button.db-active')?.focus({ preventScroll: true });
    note(editing ? 'Choose a unique voice name, then attach this block.' : 'Block selected.');
  }

  const opts = { signal: session.signal };
  dialog.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-op]');
    if (!button) return;
    const { op, id, action } = button.dataset;
    if (op === 'exit') { dialog.close(); return; }
    if (!op || busy) return;
    if (proposal && op !== 'confirm' && op !== 'cancel') {
      note('Confirm or cancel the pending action first.', true);
      return;
    }
    switch (op) {
      case 'refresh': void run(); break;
      case 'live': case 'sim':
        live = op === 'live';
        search.value = filter = '';
        catalog(); graph();
        if (board) note(live ? board.error || 'Only compatible Home Assistant devices appear here.' :
          'Simulator blocks never control hardware.', !!(live && board.error));
        break;
      case 'pick': pick(id!); break;
      case 'edit': editing = true; details(); break;
      case 'back': editing = false; selected = ''; draw(); break;
      case 'prepare': void run({ op, action: action!, entity: selected }); break;
      case 'confirm': case 'cancel': if (proposal?.ticket) void run({ op, ticket: proposal.ticket }); break;
      case 'detach': void run({ op, entity: selected }); break;
      case 'reset': case 'demo': void run({ op }); break;
    }
  }, opts);
  dialog.addEventListener('submit', event => {
    event.preventDefault();
    if (!board || proposal) return;
    const data = new FormData(event.target as HTMLFormElement);
    const op = board.links.some(d => d.entity === selected) ? 'edit' : 'attach';
    void run({ op, entity: selected, name: String(data.get('name')), guard: String(data.get('guard') || ''),
      protected: data.has('protected') });
  }, opts);
  search.addEventListener('input', () => { filter = search.value.toLowerCase(); catalog(); }, opts);
  dialog.addEventListener('dragstart', event => {
    if (proposal || busy) return;
    drag = (event.target as HTMLElement).closest<HTMLElement>('[draggable=true]')?.dataset.id || '';
    if (drag) event.dataTransfer?.setData('text/plain', drag);
  }, opts);
  function endDrag() { drag = ''; workspace.classList.remove('db-drop'); }
  dialog.addEventListener('dragend', endDrag, opts);
  workspace.addEventListener('dragover', event => {
    if (!drag) return;
    event.preventDefault();
    workspace.classList.add('db-drop');
  }, opts);
  workspace.addEventListener('drop', event => {
    event.preventDefault();
    if (drag) pick(drag);
    endDrag();
  }, opts);
  void run();
  return () => {
    disposed = true;
    session.abort();
    resize.disconnect();
  };
}
