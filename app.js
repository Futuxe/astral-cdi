import { createWakeSession, reviewWakeCommand } from './wake.mjs';
import { mountFinder } from './plan-finder.mjs';
import { mountConversation } from './conversation.mjs';
import { mountCalendar } from './calendar.mjs';
import { mountClocks } from './clock-panel.mjs';
import { mountSound } from './sound.mjs';
import { mountReminders } from './reminder-panel.mjs';
import { mountWindowTools } from './window-tools.mjs';
import { monitor } from './resources.mjs';
import { mountFocus } from './focus.mjs';
import { mountPlanner } from './planner.mjs';
import { createVoiceSession, spokenPhrases } from './voice.mjs';
import { createPushToTalk } from './ptt.mjs';
import { briefing, createReader, localVoices, preferredVoice } from './assistant.mjs';
import { dispatchCommand, parseCommand } from './command-router.mjs';
import { mountCore } from './core.mjs';
import { createMeter, createWorkspace, panelOrder, readPreferences, spaces } from './dashboard.mjs';

const $ = selector => document.querySelector(selector);
const all = selector => document.querySelectorAll(selector);
const root = document.documentElement;
const desktop = location.hostname === 'astral-app.test' && window.chrome?.webview;
const pad = number => String(number).padStart(2, '0');
const session = performance.now();
const storage = {
  load(key) {
    try { return localStorage.getItem('astral-' + key); } catch { return null; }
  },
  save(key, value) {
    try { localStorage.setItem('astral-' + key, JSON.stringify(value)); return true; }
    catch { return false; }
  }
};
const workspace = createWorkspace(storage.load('workspace'));

const meter = createMeter(window.AudioContext);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const core = mountCore($('#core'), () => wake.level || voice.level || meter.level());
const dateFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', month: 'long', day: 'numeric' });
const palette = $('#launcher');
const query = $('#launcher-query');
const results = $('#launcher-results');
const talk = $('#talk');
let toastTimer;
let savedPreferences;
try {
  savedPreferences = localStorage.getItem('astral-preferences');
} catch { /* The dashboard works without local storage. */ }
const preferences = readPreferences(savedPreferences);

let voiceCommands = Boolean(desktop);
try { if (localStorage.getItem('astral-voice') === 'levels') voiceCommands = false; } catch {}
function show(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
}

function log(message) {
  const now = new Date();
  const row = document.createElement('li');
  const label = document.createElement('span');
  const time = document.createElement('time');
  label.textContent = message;
  time.dateTime = now.toISOString();
  time.textContent = pad(now.getHours()) + ':' + pad(now.getMinutes());
  row.append(label, time);
  for (const [list, count] of [[$('#activity-list'), 50], [$('#recent-list'), 3]]) {
    list.prepend(row.cloneNode(true));
    if (list.children.length > count) list.lastElementChild.remove();
  }
}

function updateMotion() {
  const animate = ['on', 'eco'].includes(preferences.motion) || (preferences.motion === 'system' && !motion.matches);
  if (!animate && ptt.state !== 'idle') cancelAudio();
  core.appearance(preferences.theme, animate, preferences.motion === 'eco');
}
function updatePreferences() {
  root.dataset.theme = preferences.theme;
  $('#voice-mode-row').hidden = !desktop;
  $('#wake-options').hidden = !voiceCommands;
  $('#mute-shortcut').hidden = $('#mute-key').hidden = !desktop;
  if (!voiceCommands && wake.active) wake.stop();
  $('#voice-mode').value = voiceCommands ? 'command' : 'levels';
  $('#native-help').hidden = !voiceCommands;
  $('#visualizer-help').hidden = voiceCommands;
  $('#mic-help').textContent = voiceCommands ? 'Say “Astral…” · English commands' : 'Audio visualizer · Local only';
  if (!wake.active) $('#talk span').textContent = voiceCommands ? 'Push to talk' : 'Start visualizer';
  $('#theme').value = preferences.theme;
  $('#motion').value = preferences.motion;
  $('#ptt-key').checked = preferences.shortcut;
  $('#talk kbd').hidden = !preferences.shortcut || wake.active;
  updateMotion();
}

$('#preferences').addEventListener('change', () => {
  voiceCommands = Boolean(desktop) && $('#voice-mode').value === 'command';
  preferences.theme = $('#theme').value;
  preferences.motion = $('#motion').value;
  preferences.shortcut = $('#ptt-key').checked;
  updatePreferences();
  log('Preferences changed');
  try {
    localStorage.setItem('astral-preferences', JSON.stringify(preferences));
    if (desktop) localStorage.setItem('astral-voice', $('#voice-mode').value);
  }
  catch { log('Preferences limited to this session'); }
});
motion.addEventListener('change', updateMotion);

const sound = mountSound({ $, log, openPanel, storage });
function renderMic(state) {
  sound.duck(state !== 'idle');
  root.dataset.mic = state;
  $('#voice-state').textContent = { idle: 'Standby', requesting: 'Mic permission', listening: 'Listening' }[state];
  $('#talk span').textContent = state === 'listening' ? (voiceCommands ? 'Cancel command' : 'Stop visualizer') : state === 'requesting' ? 'Waiting' : voiceCommands ? 'Push to talk' : 'Start visualizer';
  talk.disabled = state === 'requesting';
  talk.setAttribute('aria-pressed', String(state === 'listening'));
  $('#voice-cancel').hidden = state === 'idle';
  if (state === 'requesting') log('Microphone requested');
  if (state === 'listening') log('Microphone on');
}

const voice = createVoiceSession({
  send: data => desktop.postMessage(data),
  update: renderMic,
  review(phrase) {
    log('Voice command ready');
    $('#heard').textContent = phrase;
    openPanel('voice-review');
  },
  report(reason) {
    const message = {
      cancelled: 'Voice command cancelled.',
      timeout: 'Listening timed out. Try again or type with Ctrl+K.',
      denied: 'Microphone access declined. Press Ctrl+K to type.',
      unavailable: 'No usable English recognizer or microphone. Try Ctrl+K or the visualizer in Settings.',
      unrecognized: 'Try “Astral, show status” or open the English commands list.'
    }[reason];
    log('Voice request · ' + reason);
    show(message);
  }
});
let wakeProposal;
const wakeLabels = {
  off: 'Off', requesting: 'Mic permission', waiting: 'Wake word on', awake: 'Listening',
  paused: 'Wake word paused', resuming: 'Resuming', stopping: 'Stopping'
};
function showWakeIndicator() {
  const panel = $('dialog[open]');
  const strip = $('#wake-strip');
  strip.hidden = !wake.active || !panel || panel.id === 'preferences';
  if (!strip.hidden) {
    strip.textContent = wakeLabels[wake.state] + ' · Turn off wake word';
    if (strip.parentElement !== panel) panel.querySelector('.heading').after(strip);
  }
  $('#compact-mute').hidden = !wake.active;
  $('#compact-mute').textContent = wake.state === 'awake' ? 'Listening · Mute' : 'Mute mic';
}
function renderWake(state) {
  const before = root.dataset.wake;
  root.dataset.wake = state;
  const active = state !== 'off';
  const button = $('#wake-enable');
  button.textContent = active ? 'Turn off wake word' : 'Listen for “Astral”';
  button.setAttribute('aria-pressed', String(active));
  button.disabled = state === 'stopping';
  $('#talk kbd').hidden = active || !preferences.shortcut;
  if (!active) {
    if (wakeProposal) {
      wakeProposal = undefined;
      $('#voice-review').close();
    }
    renderMic('idle');
    if (reader.active) sound.duck(true);
    log('Wake microphone off');
  } else {
    root.dataset.mic = state === 'awake' ? 'listening' : state;
    $('#voice-state').textContent = wakeLabels[state];
    $('#talk span').textContent = state === 'requesting' ? 'Cancel' : 'Mute mic';
    $('#voice-cancel').hidden = state !== 'awake';
    talk.disabled = state === 'stopping';
    talk.setAttribute('aria-pressed', 'true');
    sound.duck(state === 'awake' || reader.active);
    if (state === 'waiting' && before === 'requesting') {
      log('Wake microphone on');
      show('Say “Astral” followed by a command.');
    }
  }
  showWakeIndicator();
}
function handleWakeCommand(command, phrase) {
  const current = $('dialog[open]');
  if (current && (['planner','reminders','reader','voice-review','rounds','focus-report','arrange'].includes(current.id) ||
      (current.id === 'assistant' && $('#ask-query').value.trim()) ||
      (current.id === 'launcher' && query.value.trim()))) {
    $('#wake-strip').textContent = 'Close this panel first · Turn off wake word';
    log('Voice action skipped while editing');
    return;
  }
  const intent = parseCommand(command);
  if (!intent.ok || !voiceCommands) return;
  log('Wake command recognized');
  if (reviewWakeCommand(intent, timer, $('#wake-review').checked)) {
    wakeProposal = command;
    $('#heard').textContent = 'Astral ' + phrase;
    openPanel('voice-review');
    return;
  }
  if (current && current.id !== 'assistant') current.close();
  if (current?.id === 'assistant' && intent.action !== 'ask') current.close();
  if (root.dataset.quiet === 'on' && !['timer','stopSound','quiet','fullscreen'].includes(intent.action)) focus.quiet(false);
  run(command);
}
const wake = createWakeSession({
  send: data => desktop.postMessage(data),
  update: renderWake,
  command: handleWakeCommand,
  report(reason) {
    show({
      denied: 'Wake microphone declined. Push to talk is still available.',
      unavailable: 'Wake mode stopped. Check your English recognizer and microphone.',
      timeout: 'No command heard. Waiting for “Astral”.',
      retry: 'Try “Astral, show status”.',
      off: 'Wake microphone off.'
    }[reason]);
  }
});
$('#wake-enable').addEventListener('click', () => {
  if (wake.active) { wake.stop(); return; }
  if (!desktop || !voiceCommands || ptt.state !== 'idle' || voice.state !== 'idle') return;
  $('#preferences').close();
  wake.start();
});
$('#compact-mute').addEventListener('click', wake.stop);
$('#wake-strip').addEventListener('click', wake.stop);
window.addEventListener('pagehide', wake.stop);
if (desktop) {
  desktop.addEventListener('message', event => wake.receive(event.data));
  desktop.addEventListener('message', event => voice.receive(event.data));
  for (const phrase of spokenPhrases) {
    const row = document.createElement('li');
    row.textContent = 'Astral ' + phrase;
    $('#voice-phrases').append(row);
  }
}
$('#accept-voice').addEventListener('click', () => {
  const command = wakeProposal ?? voice.take();
  wakeProposal = undefined;
  $('#voice-review').close();
  if (command) run(command);
});
$('#voice-review').addEventListener('close', () => {
  if ($('#voice-review').open) return;
  if (voice.take() || wakeProposal) log('Voice command discarded');
  wakeProposal = undefined;
  $('#heard').textContent = '';
});

const ptt = createPushToTalk({
  mediaDevices: navigator.mediaDevices,
  onState(state, stream) {
    if (!stream) meter.close();
    else if (!meter.open(stream)) throw new Error('audio_meter_unavailable');
    renderMic(state);
  },
  onError(error) {
    const denied = error?.name === 'NotAllowedError';
    log(denied ? 'Microphone denied' : 'Microphone unavailable');
    show(denied ? 'Microphone access denied. You can still use commands.' : 'Microphone unavailable. Try a connected input on HTTPS or localhost.');
  },
  onComplete() {
    log('Audio discarded');
    show('Microphone off. Audio discarded.');
  }
});

function cancelAudio() {
  voice.cancel();
  if (ptt.state === 'idle') return;
  ptt.stop(true);
  log('Capture cancelled');
}
function toggleAudio() {
  if (wake.active) { wake.stop(); return; }
  if (voiceCommands) {
    if (voice.state === 'idle') voice.start();
    else voice.cancel();
    return;
  }
  if (ptt.state === 'listening') ptt.stop();
  else if (ptt.state === 'idle') {
    if (!window.AudioContext) { show('Audio visualization is unavailable.'); return; }
    if (preferences.motion === 'off' || (motion.matches && preferences.motion === 'system')) {
      show('Sphere motion is off. Choose Animated or Economy to visualize audio.');
      return;
    }
    ptt.start();
  }
}
talk.addEventListener('click', toggleAudio);
$('#voice-cancel').addEventListener('click', () => wake.active ? wake.cancelTurn() : cancelAudio());
window.addEventListener('pagehide', cancelAudio);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAudio();
    if ($('#voice-review').open) $('#voice-review').close();
  }
  else tick();
});

const engine = window.speechSynthesis;
const reader = createReader(engine, window.SpeechSynthesisUtterance, state => {
  const message = {
    speaking: 'Reading aloud', finished: 'Reading complete', stopped: 'Reading stopped', failed: 'Local voice unavailable'
  }[state];
  sound.duck(state === 'speaking');
  $('#reader-state').textContent = message;
  $('#speech-text').readOnly = state === 'speaking';
  $('#brief-me').disabled = state === 'speaking' || Boolean($('#speech-text').value.trim());
  $('#stop-speech').disabled = state !== 'speaking';
  $('#speak').disabled = state === 'speaking';
  $('#voices').disabled = state === 'speaking';
  log(message);
});
let selectedVoiceURI;
$('#voices').addEventListener('change', event => { selectedVoiceURI = event.target.value; });
function refreshVoices() {
  const voices = localVoices(engine);
  const select = $('#voices');
  const preferred = preferredVoice(voices, selectedVoiceURI);
  select.replaceChildren();
  for (const voice of voices) {
    const option = document.createElement('option');
    option.value = voice.voiceURI;
    option.textContent = voice.name + ' · ' + voice.lang;
    select.append(option);
  }
  if (preferred) select.value = preferred.voiceURI;
  if (reader.active) return;
  select.disabled = $('#speak').disabled = !voices.length;
  $('#reader-state').textContent = voices.length ? 'Ready to read on this device.' : 'No installed voice available in this browser.';
}
const getResources = monitor({ desktop, $, refresh: drawStatus });
function drawStatus() {
  const rows = [
    ['Host', desktop ? 'Windows desktop' : 'Browser preview'],
    ['Connection', navigator.onLine ? 'Online' : 'Offline'],
    ...getResources(),
    ['Workspace', workspace.name + ' · ' + workspace.layout],
    ['Timer', $('#remaining').textContent + (timer.running ? ' running' : ' stopped')],
    ['Microphone', wake.active ? wakeLabels[wake.state] : root.dataset.mic === 'listening' ? 'Listening' : root.dataset.mic === 'requesting' ? 'Requesting' : 'Off'],
    ['Local voices', localVoices(engine).length],
    ['Session', $('#uptime').textContent]
  ];
  const details = $('#status-details');
  details.replaceChildren();
  for (const [label, value] of rows) {
    const name = document.createElement('dt');
    const info = document.createElement('dd');
    name.textContent = label;
    info.textContent = value;
    details.append(name, info);
  }
}
$('#console-shortcut').addEventListener('click', openLauncher);
$('#refresh-status').addEventListener('click', drawStatus);
$('#speak').addEventListener('click', () => {
  if (!reader.read($('#speech-text').value, $('#voices').value)) {
    $('#reader-state').textContent = 'Enter readable text and select an available local voice.';
  }
});
function readDraft(text = '') {
  openPanel('reader');
  $('#speech-text').value = text;
  $('#brief-me').disabled = Boolean(text.trim());
  $('#speech-text').focus();
}
function prepareBriefing() {
  focus.tick();
  readDraft(briefing({
    time: new Date(), space: workspace.name, plan: planner.current(),
    timer, minutesToday: focus.minutesToday(), series: focus.series, goal: focus.goal
  }));
  log('Briefing prepared');
}
$('#brief-me').addEventListener('click', prepareBriefing);
$('#speech-text').addEventListener('input', () => {
  $('#brief-me').disabled = Boolean($('#speech-text').value.trim()) || reader.active;
});
$('#stop-speech').addEventListener('click', reader.cancel);
$('#reader').addEventListener('close', () => {
  if ($('#reader').open) return;
  reader.cancel();
  $('#speech-text').value = '';
  $('#brief-me').disabled = false;
});
engine?.addEventListener('voiceschanged', () => {
  if ($('#reader').open) refreshVoices();
  if ($('#system').open) drawStatus();
});
window.addEventListener('pagehide', reader.cancel);
document.addEventListener('visibilitychange', () => { if (document.hidden) reader.cancel(); });

function openPanel(id) {
  cancelAudio();
  const panel = document.getElementById(id);
  const current = $('dialog[open]');
  if (current === panel) return;
  if (current?.id === 'reader') reader.cancel();
  current?.close();
  if (id === 'system') drawStatus();
  if (id === 'arrange') previewLayout(workspace.positions);
  if (id === 'reader') refreshVoices();
  panel.showModal();
  syncWakePanel();
  core.covered(true);
  if (id === 'preferences') log('Settings opened');
  if (id === 'projects') log('Projects opened');
}
function syncWakePanel() {
  if (!wake.active) return;
  wake.pause($('#reader').open || $('#voice-review').open);
  showWakeIndicator();
}
for (const dialog of all('dialog')) dialog.addEventListener('close', () => {
  core.covered(Boolean($('dialog[open]')));
  syncWakePanel();
});
for (const button of all('[data-panel]')) button.addEventListener('click', () => openPanel(button.dataset.panel));
for (const button of all('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());

const planner = mountPlanner({ $, workspace, storage, openPanel, log, show });

function readLayout() {
  return {
    mirror: $('#mirror').checked,
    clockBelow: $('#clock-below').checked,
    timerBelow: $('#timer-below').checked
  };
}
function previewLayout(options) {
  $('#arrange-title').textContent = workspace.name + ' panels';
  $('#mirror').checked = options.mirror;
  $('#clock-below').checked = options.clockBelow;
  $('#timer-below').checked = options.timerBelow;
  const [left, right] = panelOrder(options);
  $('#slot-a').textContent = left[0];
  $('#slot-b').textContent = right[0];
  $('#slot-c').textContent = left[1];
  $('#slot-d').textContent = right[1];
}
$('#arrange').addEventListener('change', () => previewLayout(readLayout()));
$('#reset-positions').addEventListener('click', () => previewLayout({ mirror: false, clockBelow: false, timerBelow: false }));
$('#save-positions').addEventListener('click', () => {
  workspace.arrange(readLayout());
  const saved = storage.save('workspace', workspace.snapshot());
  $('#arrange').close();
  drawWorkspace();
  log('Panel positions changed');
  show(saved ? workspace.name + ' layout saved.' : 'Layout kept in this window only.');
});
$('#help-command').addEventListener('click', openLauncher);
function drawWorkspace() {
  const { mirror, clockBelow, timerBelow } = workspace.positions;
  root.dataset.mirror = String(mirror);
  root.dataset.clockBelow = String(clockBelow);
  root.dataset.timerBelow = String(timerBelow);
  planner.display();
  const layout = workspace.layout.toLowerCase();
  root.dataset.layout = layout;
  for (const button of all('[data-space]')) {
    button.setAttribute('aria-pressed', String(button.dataset.space === workspace.name));
  }
  for (const button of all('button[data-layout]')) {
    button.setAttribute('aria-pressed', String(button.dataset.layout === layout));
  }
}

const focus = mountFocus({ $, all, storage, openPanel, show, log, cancelAudio, onComplete: sound.onComplete, onDraw: core.countdown });
const { timer } = focus;
const clocks = mountClocks({ $, openPanel, storage, log });
const reminders = mountReminders({ $, storage, openPanel, root, log, chime: sound.chime });

const calendar = mountCalendar({ $, openPanel, reminders, focus, log });

function tick() {
  const now = new Date();
  $('#clock').textContent = pad(now.getHours()) + ':' + pad(now.getMinutes());
  $('#seconds').textContent = pad(now.getSeconds());
  $('#date').textContent = dateFormat.format(now);
  $('.ruler').style.setProperty('--day', (now.getHours() * 60 + now.getMinutes()) / 14.4 + '%');
  const up = Math.floor((performance.now() - session) / 1000);
  $('#uptime').textContent = [Math.floor(up / 3600), Math.floor(up / 60) % 60, up % 60].map(pad).join(':');
  focus.tick();
  reminders.tick();
  clocks.tick();
  calendar.tick();
  if ($('#system').open) drawStatus();
}

function addProject(name, description, href) {
  const row = document.createElement('li');
  row.dataset.filter = (name + ' ' + description.split(' · ')[0]).toLowerCase();
  const label = document.createElement(href ? 'a' : 'strong');
  if (href) {
    label.href = href;
    label.target = '_blank';
    label.rel = 'noopener noreferrer';
  }
  label.textContent = name;
  const detail = document.createElement('span');
  detail.textContent = description;
  row.append(label, detail);
  $('#project-list').append(row);
  $('#project-query').hidden = false;
}
const projectQuery = $('#project-query');
const projectScan = $('#project-scan');
const feedback = $('#scan-feedback');
function filterProjects() {
  const terms = projectQuery.value.toLowerCase().trim().split(/\s+/);
  const items = [...$('#project-list').children];
  for (const item of items) item.hidden = !terms.every(term => item.dataset.filter.includes(term));
  $('#no-projects').hidden = !items.length || items.some(item => !item.hidden);
}
projectQuery.addEventListener('input', filterProjects);
function requestScan() {
  if (!desktop || projectScan.disabled) return;
  openPanel('projects');
  log('Folder picker opened');
  projectScan.disabled = true;
  feedback.textContent = 'Waiting for a folder…';
  desktop.postMessage({ type: 'scan-projects' });
}
function cancelScan() {
  if (!desktop || !projectScan.disabled || $('#cancel-scan').disabled) return;
  $('#cancel-scan').disabled = true;
  feedback.textContent = 'Stopping scan…';
  desktop.postMessage({ type: 'cancel-scan' });
}
$('#cancel-scan').addEventListener('click', cancelScan);
$('#projects').addEventListener('close', cancelScan);
function renderScan(message) {
  const busy = message.status === 'scanning';
  projectScan.disabled = busy;
  $('#cancel-scan').hidden = !busy;
  $('#cancel-scan').disabled = false;
  if (busy) {
    feedback.textContent = 'Checking project markers…';
    return;
  }
  if (message.status === 'cancelled') {
    feedback.textContent = 'Cancelled. Your previous results are unchanged.';
    log('Project scan cancelled');
    return;
  }
  feedback.textContent = '';
  if (message.status !== 'complete' || !Array.isArray(message.projects)) {
    log('Folder scan failed');
    $('#project-help').textContent = 'Could not scan this folder. Choose a folder you can access.';
    return;
  }
  $('#project-list').replaceChildren();
  projectQuery.hidden = true;
  projectQuery.value = '';
  for (const project of message.projects) addProject(project.name, project.kind + ' · ' + project.path);
  filterProjects();
  const count = message.projects.length;
  const summary = count + (count === 1 ? ' project found' : ' projects found');
  $('#project-help').textContent = summary + ' in ' + message.folder + ' and its immediate subfolders. ' + (message.message || '');
  log(summary);
}
if (desktop) {
  $('#host').textContent = 'Windows desktop';
  $('#project-help').textContent = 'Choose a folder to check it and its immediate subfolders for project markers. Only names and file metadata are read.';
  $('#project-scan').hidden = false;
  $('#project-scan').addEventListener('click', requestScan);
  desktop.addEventListener('message', event => {
    if (event.data?.type === 'project-scan-result') renderScan(event.data);
  });
} else {
  $('#project-help').textContent = 'Explore public projects on GitHub. Local folder scanning is available in Astral for Windows.';
  addProject('Astral CDI ↗', 'Windows dashboard', 'https://github.com/Futuxe/astral-cdi');
  addProject('ACWA ↗', 'Portfolio website', 'https://github.com/Futuxe/futuxe.github.io');
  addProject('Emberfall ↗', 'Browser RPG', 'https://github.com/Futuxe/rpggame');
}

const conversation = mountConversation({
  $, all, openPanel, readDraft, log,
  snapshot() {
    focus.tick();
    return {
      time: new Date(), timer, space: workspace.name, plan: planner.current(), openTasks: planner.openTasks(),
      days: focus.days(), series: focus.series, goal: focus.goal, reminders: reminders.list(), resources: getResources()
    };
  },
  destinations: {
    plan: planner.edit, history: focus.report, rounds: focus.rounds, calendar: calendar.open,
    status: () => openPanel('system'), reminders: reminders.open, clocks: clocks.open, commands: openLauncher
  }
});

const finder = mountFinder({
  $, planner, reminders, openPanel, log,
  selectWorkspace(name) {
    if (name !== workspace.name) handlers.workspace(name);
  }
});
const handlers = {
  find: finder.open,
  ask: conversation.open,
  ...mountWindowTools({ desktop, $, all, root, openPanel, cancelAudio, show, log,
    changed: () => document.dispatchEvent(new Event('astral-window-change')) }),
  sound: sound.open,
  stopSound: sound.stop,
  reminders: reminders.open,
  calendar: calendar.open,
  clocks: clocks.open,
  answer: clocks.answer,
  plan: planner.edit,
  arrange: () => openPanel('arrange'),
  shortcuts: () => openPanel('shortcuts'),
  dashboard: () => window.scrollTo(0, 0),
  projects: () => openPanel('projects'),
  settings: () => openPanel('preferences'),
  activity: () => openPanel('activity'),
  workspace(name) {
    if (name !== workspace.name) conversation.reset();
    workspace.select(name);
    storage.save('workspace', workspace.snapshot());
    drawWorkspace();
    log(name + ' workspace active');
    show(name + ' · ' + workspace.layout + ' layout');
  },
  layout(name) {
    workspace.setLayout(name);
    storage.save('workspace', workspace.snapshot());
    drawWorkspace();
    log(name + ' layout selected');
    show(workspace.name + ' · ' + name + ' layout');
  },
  timer: focus.control,
  duration: focus.duration,
  history: focus.report,
  rounds: focus.rounds,
  quiet: () => focus.quiet(true),
  status: () => openPanel('system'),
  time: () => { show('Local time · ' + $('#clock').textContent); log('Time checked'); },
  date: () => { show($('#date').textContent); log('Date checked'); },
  reader: readDraft,
  briefing: prepareBriefing,
  scanProjects: desktop ? requestScan : undefined
};
function run(command) {
  const result = dispatchCommand(command, handlers);
  if (!result.ok) {
    log('Command unavailable');
    show('This command is unavailable.');
  }
}
for (const button of all('[data-space]')) button.addEventListener('click', () => run('workspace ' + button.dataset.space));
for (const button of all('button[data-layout]')) button.addEventListener('click', () => run('layout ' + button.dataset.layout));

function renderResults() {
  const actions = [
    ['Open dashboard', 'Home', 'open dashboard'],
    ['All plans', 'Find tasks and notes in every workspace', 'search plans'],
    ['Ask Astral', 'Local questions · Alt+A', 'open assistant'],
    ['Open plan', workspace.name + ' tasks and notes', 'open plan'],
    ['Focus sounds', 'Rain, Surf, Drift and Brown noise', 'focus sounds'],
    ['Stop sounds', 'Silence ambient audio', 'stop sound'],
    ['Open reminders', 'One-time and repeating alerts', 'reminders'],
    ['System status', 'PC info and quick actions', 'status'],
    ['Give me a briefing', 'Time, next task and focus progress', 'briefing'],
    ['Read aloud', 'Local voice', 'open reader'],
    ['Calendar', 'Browse scheduled reminders', 'open calendar'],
    ['World clocks', 'Pin up to six cities', 'world clocks'],
    ['Show time', 'Local clock', 'time'],
    ['Show date', 'Calendar', 'date'],
    ['Open projects', desktop ? 'Local folders' : 'Public projects', 'open projects'],
    ['Open activity', 'Session log', 'open activity'],
    ['Open settings', 'Theme and motion', 'open settings'],
    ['Arrange panels', workspace.name + ' layout', 'arrange panels'],
    ['Keyboard shortcuts', 'Help', 'shortcuts'],
    ...spaces.map(name => ['Switch to ' + name, 'Workspace', 'workspace ' + name]),
    ['Use tiled layout', 'Current workspace', 'layout tiled'],
    ['Use floating layout', 'Current workspace', 'layout floating'],
    timer.running ? ['Pause timer', 'Focus timer', 'timer pause'] : ['Start timer', timer.minutes + ' min', 'timer start'],
    ['Reset timer', 'Focus timer', 'timer reset'],
    ['Focus view', 'Hide distractions', 'focus view'],
    ['Focus rounds', 'Pomodoro · Focus and breaks', 'focus rounds'],
    ['Focus history', 'Custom timer and daily goal', 'focus history']
  ];
  if (desktop) actions.push(
    root.dataset.fullscreen === 'on' ? ['Exit fullscreen', 'F11', 'exit fullscreen'] : ['Enter fullscreen', 'F11', 'fullscreen'],
    ['Mini timer', 'Always on top · Alt+M', 'mini timer'],
    ['Windows apps', 'Calculator, Notepad, Paint', 'open apps'],
    ['Scan for projects', 'Choose a folder', 'scan projects']
  );
  const exact = parseCommand(query.value);
  const direct = exact.ok && typeof handlers[exact.action] === 'function';
  const terms = query.value.toLowerCase().trim().split(/\s+/);
  results.replaceChildren();
  if (exact.error === 'invalid_answer') {
    results.textContent = exact.message;
    return;
  }
  const directLabel = {
    find: 'Search all plans', ask: 'Ask Astral', calendar: 'Open calendar', clocks: 'World clocks', answer: exact.value?.result,
    sound: 'Open focus sounds', stopSound: 'Stop focus sounds',
    reminders: exact.value?.text ? 'Review reminder' : 'Open reminders',
    fullscreen: exact.value ? 'Enter fullscreen' : 'Exit fullscreen', mini: 'Open mini timer', apps: 'Choose a Windows app',
    rounds: 'Review focus rounds', quiet: 'Open focus view', history: 'Focus history',
    arrange: 'Arrange panels', shortcuts: 'Keyboard shortcuts',
    plan: 'Edit ' + workspace.name + ' plan',
    briefing: 'Review workspace briefing', reader: 'Review text before reading', duration: 'Start ' + exact.value + ' minute timer',
    status: 'System status', layout: 'Select layout', workspace: 'Switch workspace',
    scanProjects: 'Choose a project folder', time: 'Show time', date: 'Show date',
    dashboard: 'Open dashboard', activity: 'Open activity', projects: 'Open projects',
    settings: 'Open settings', timer: 'Focus timer'
  };
  const details = {
    reader: 'Local voice', plan: 'Review draft', reminders: 'Review draft', answer: exact.value?.query
  };
  const choices = direct ? [[directLabel[exact.action], details[exact.action] ?? query.value, query.value]] : actions;
  for (const [title, detail, command] of choices) {
    const words = [title, detail, command].join(' ').toLowerCase();
    if (!direct && !terms.every(term => words.includes(term))) continue;
    const button = document.createElement('button');
    const label = document.createElement('span');
    const subtitle = document.createElement('small');
    label.textContent = title;
    subtitle.textContent = detail;
    button.className = 'result';
    button.append(label, subtitle);
    button.addEventListener('click', () => {
      palette.close();
      run(command);
    });
    results.append(button);
  }
  if (!results.childElementCount) results.textContent = 'No matching commands.';
}
function openLauncher() {
  openPanel('launcher');
  query.value = '';
  renderResults();
  results.scrollTop = 0;
  query.focus();
}
$('#search').addEventListener('click', openLauncher);
$('#answer-another').addEventListener('click', openLauncher);
$('#answer-read').addEventListener('click', () => readDraft($('#answer-value').textContent));
palette.addEventListener('close', () => {
  if (palette.open) return;
  query.value = '';
  results.replaceChildren();
});
query.addEventListener('input', renderResults);
query.addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (event.key === 'ArrowDown' || event.key === 'Enter') {
    event.preventDefault();
    if (event.key === 'Enter') results.firstElementChild?.click();
    else results.firstElementChild?.focus();
  }
});
results.addEventListener('keydown', event => {
  const buttons = [...results.children];
  const index = buttons.indexOf(document.activeElement);
  if (!buttons.length || !['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'Home') buttons[0].focus();
  if (event.key === 'End') buttons.at(-1).focus();
  if (event.key === 'ArrowDown') buttons[Math.min(index + 1, buttons.length - 1)].focus();
  if (event.key === 'ArrowUp') (buttons[index - 1] || query).focus();
});
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing) return;
  if (wake.active && event.altKey && event.shiftKey && event.code === 'KeyM') {
    event.preventDefault();
    wake.stop();
    return;
  }
  if (wake.state === 'awake' && event.key === 'Escape') {
    event.preventDefault();
    wake.cancelTurn();
    return;
  }
  if (root.dataset.mini === 'on') {
    if (event.altKey && event.code === 'KeyS') { event.preventDefault(); sound.stop(); return; }
    if (event.key === 'Escape' || (event.altKey && event.code === 'KeyM')) {
      event.preventDefault();
      if (!event.repeat) $('#mini-return').click();
    }
    return;
  }
  if (desktop && event.key === 'F11' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    if (!event.repeat) handlers.fullscreen();
    return;
  }
  if (desktop && event.key === 'Escape' && root.dataset.fullscreen === 'on' && !$('dialog[open]') &&
      root.dataset.quiet !== 'on' && voice.state === 'idle' && ptt.state === 'idle') {
    event.preventDefault();
    if (!event.repeat) handlers.fullscreen(false);
    return;
  }
  if (root.dataset.quiet === 'on') {
    if (event.key === 'Escape' && !$('dialog[open]')) focus.quiet(false);
    return;
  }
  if ($('#planner').open || $('#reminders').open) return;
  if (!$('dialog[open]') && !event.ctrlKey && !event.metaKey) {
    const action = event.altKey
      ? /^[1-4]$/.test(event.key) ? 'workspace ' + spaces[Number(event.key) - 1]
        : { KeyG: 'search plans', KeyA: 'open assistant', KeyC: 'open calendar', KeyT: 'focus rounds', KeyW: 'world clocks', KeyS: 'focus sounds', KeyR: 'reminders', KeyN: 'open plan', KeyL: 'arrange panels', KeyF: 'focus view', KeyM: desktop ? 'mini timer' : null }[event.code]
      : event.key === '?' ? 'shortcuts' : null;
    if (action) {
      event.preventDefault();
      if (!event.repeat) run(action);
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (!event.repeat) openLauncher();
  }
  if (event.key === 'Escape') { cancelAudio(); reader.cancel(); }
  if (event.code !== 'Space' || $('dialog[open]') || event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.target.closest('button,a,input,textarea,select,[contenteditable]')) return;
  if (!preferences.shortcut) return;
  event.preventDefault();
  if (!event.repeat) toggleAudio();
});

function showConnection() {
  $('.connection').classList.toggle('offline', !navigator.onLine);
  $('#connection').textContent = navigator.onLine ? 'Online' : 'Offline';
}
window.addEventListener('online', showConnection);
window.addEventListener('offline', showConnection);
const fullscreen = $('#fullscreen');
if (desktop) $('#full-shortcut').hidden = $('#full-key').hidden = false;
if (document.fullscreenEnabled && !desktop) {
  fullscreen.hidden = false;
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.requestFullscreen();
    } catch { show('Fullscreen is unavailable.'); }
  });
  document.addEventListener('fullscreenchange', () => {
    fullscreen.title = document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen';
    fullscreen.setAttribute('aria-label', fullscreen.title);
    $('#fullscreen use').setAttribute('href', document.fullscreenElement ? '#shrink' : '#expand');
  });
}

updatePreferences();
showConnection();
drawWorkspace();
tick();
setInterval(tick, 1000);
log('Dashboard loaded');
log('Microphone off');
log(workspace.name + ' workspace active');
