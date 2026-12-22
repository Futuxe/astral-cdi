import { city, cityTime, findZones, zoneFor } from './answers.mjs';

export function savedClocks(raw) {
  try {
    const saved = JSON.parse(raw);
    if (Array.isArray(saved)) return [...new Set(saved.slice(0, 20)
        .filter(value => typeof value === 'string').map(zoneFor).filter(Boolean))].slice(0, 6);
  } catch { /* Invalid clock lists use the default cities. */ }
  return ['UTC', 'Europe/London', 'America/New_York', 'Asia/Tokyo'];
}

export function mountClocks({ $, openPanel, storage, log }) {
  const panel = $('#clocks');
  const list = $('#city-list');
  const query = $('#city-input');
  const choices = $('#city-choices');
  const status = $('#city-feedback');
  const zones = savedClocks(storage.load('clocks'));
  let minute = -1;
  let active;
  const labels = new Map();

  function tick() {
    const current = Math.floor(Date.now() / 60000);
    if (current === minute) return;
    if (panel.open) {
      minute = current;
      for (const [zone, label] of labels) label.textContent = cityTime(zone);
    }
    if ($('#answer').open && active?.zone) {
      minute = current;
      $('#answer-value').textContent = cityTime(active.zone);
    }
  }
  function button(label, name, onClick) {
    const el = document.createElement('button');
    el.textContent = label;
    el.setAttribute('aria-label', name);
    el.addEventListener('click', onClick);
    return el;
  }
  function change(message) {
    status.textContent = storage.save('clocks', zones) ? message : 'Saved in this window only.';
    log(message);
    draw();
    query.focus();
  }
  function pin(zone) {
    if (zones.includes(zone)) { status.textContent = 'Already pinned.'; return; }
    if (zones.length >= 6) { status.textContent = 'Unpin a clock first. You can keep six.'; return; }
    zones.push(zone);
    query.value = '';
    change('World clock added');
  }
  function matches() {
    choices.replaceChildren();
    if (!query.value.trim()) return;
    for (const zone of findZones(query.value)) {
      const pinned = zones.includes(zone);
      const add = button(zone.replaceAll('_', ' ') + (pinned ? ' · Pinned' : ' +'), 'Pin ' + zone, () => pin(zone));
      add.disabled = pinned;
      choices.append(add);
    }
    if (!choices.childElementCount) choices.textContent = 'No match. Search by city or region.';
  }
  function draw() {
    labels.clear();
    list.replaceChildren();
    for (const zone of zones) {
      const row = document.createElement('li');
      const info = document.createElement('div');
      const name = document.createElement('strong');
      const time = document.createElement('span');
      name.textContent = city(zone);
      time.textContent = cityTime(zone);
      labels.set(zone, time);
      info.append(name, time);
      row.append(info, button('×', 'Unpin ' + city(zone), () => {
        zones.splice(zones.indexOf(zone), 1);
        change('World clock removed');
      }));
      list.append(row);
    }
    matches();
  }
  function open() {
    query.value = '';
    status.textContent = '';
    draw();
    openPanel('clocks');
    query.focus();
  }
  function answer(value) {
    if (!value?.result) return;
    active = value;
    $('#answer-label').textContent = value.query;
    $('#answer-value').textContent = value.result;
    $('#answer-pin').hidden = !value.zone;
    $('#answer-pin').textContent = zones.includes(value.zone) ? 'Show clocks' : 'Pin clock';
    openPanel('answer');
    log(value.zone ? 'World time checked' : 'Calculation complete');
  }
  $('#answer-pin').addEventListener('click', () => {
    const zone = active?.zone;
    if (!zone) return;
    open();
    if (!zones.includes(zone)) pin(zone);
  });
  $('#answer').addEventListener('close', () => {
    if ($('#answer').open) return;
    active = null;
    $('#answer-label').textContent = $('#answer-value').textContent = '';
  });
  query.addEventListener('input', matches);
  query.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    const zone = zoneFor(query.value);
    if (zone) pin(zone);
    else status.textContent = 'Choose a city from the results.';
  });
  $('#clock-open').addEventListener('click', open);
  return { tick, open, answer };
}
