export function mountWindowTools({ desktop, $, all, root, openPanel, cancelAudio, log, show, changed = () => {} }) {
  if (!desktop) return {};
  const send = type => desktop.postMessage({ type });
  const fullscreen = $('#fullscreen');
  fullscreen.hidden = false;
  function setFullscreen(active = root.dataset.fullscreen !== 'on') {
    send(active ? 'fullscreen-enter' : 'fullscreen-exit');
  }
  fullscreen.addEventListener('click', () => setFullscreen());
  const targets = [...all('[data-app]')];
  let pending = false;
  function mini() {
    cancelAudio();
    $('dialog[open]')?.close();
    send('mini-enter');
  }
  function apps(id) {
    $('#apps-feedback').textContent = 'Choose an app to review the request in Windows.';
    openPanel('apps');
    targets.find(button => button.dataset.app === id)?.focus();
  }
  for (const id of ['#mini-open', '#apps-open', '#mini-shortcut', '#mini-key']) $(id).hidden = false;
  $('#mini-open').addEventListener('click', mini);
  $('#apps-open').addEventListener('click', () => apps());
  $('#mini-pin').addEventListener('click', () => send('mini-pin'));
  $('#mini-return').addEventListener('click', () => send('mini-exit'));
  for (const target of targets) {
    target.addEventListener('click', () => {
      if (pending) return;
      pending = true;
      for (const button of targets) button.disabled = true;
      $('#apps-feedback').textContent = 'Waiting for your decision…';
      desktop.postMessage({ type: 'choose-app', app: target.dataset.app });
    });
  }
  desktop.addEventListener('message', ({ data }) => {
    if (data?.type === 'fullscreen-state' && typeof data.active === 'boolean') {
      root.dataset.fullscreen = data.active ? 'on' : 'off';
      fullscreen.title = (data.active ? 'Exit' : 'Enter') + ' fullscreen (F11)';
      fullscreen.setAttribute('aria-label', fullscreen.title);
      fullscreen.setAttribute('aria-pressed', String(data.active));
      $('#fullscreen use').setAttribute('href', data.active ? '#shrink' : '#expand');
      if (data.ok === false) show('Fullscreen is unavailable.');
      else log(data.active ? 'Fullscreen entered' : 'Window restored');
      return;
    }
    if (data?.type === 'app-result' && pending) {
      pending = false;
      for (const button of targets) button.disabled = false;
      const message = data.status === 'started' ? data.name + ' opened.' :
        data.status === 'cancelled' ? 'Launch cancelled.' : 'Windows could not open this app.';
      $('#apps-feedback').textContent = message;
      log(message);
      if (!$('#apps').open) show(message);
    }
    if (data?.type !== 'window-state' || typeof data.mini !== 'boolean') return;
    const wasMini = root.dataset.mini === 'on';
    root.dataset.mini = data.mini ? 'on' : 'off';
    $('#quiet-controls').hidden = !data.mini;
    $('#mini-actions').hidden = !data.mini;
    $('#mini-pin').setAttribute('aria-pressed', String(data.pinned));
    $('#mini-pin').textContent = data.pinned ? 'Unpin' : 'Pin on top';
    if (data.mini === wasMini) {
      log(data.pinned ? 'Timer pinned' : 'Timer unpinned');
      return;
    }
    log(data.mini ? 'Mini timer opened' : 'Dashboard restored');
    if (data.mini) $('#quiet-toggle').focus();
    else $('#mini-open').focus();
    changed();
  });
  return { mini, apps, fullscreen: setFullscreen };
}
