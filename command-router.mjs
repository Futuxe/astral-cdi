const workspaces = new Map([['focus', 'Focus'], ['studio', 'Studio'], ['rest', 'Rest'], ['notes', 'Notes']]);
const layouts = new Map([['tiled', 'Tiled'], ['floating', 'Floating']]);

export function parseCommand(input) {
  if (typeof input !== 'string' || input.length > 80) return { ok: false, error: 'invalid_input' };
  const command = input.trim().replace(/\s+/g, ' ').toLowerCase();
  if (command === 'open dashboard') return { ok: true, action: 'dashboard' };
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
