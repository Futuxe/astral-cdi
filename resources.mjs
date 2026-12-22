export function readResources(message) {
  if (message?.type !== 'resources') return null;
  const percent = n => Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
  const { totalMiB, availableMiB, uptimeSeconds } = message;
  const memory = Number.isSafeInteger(totalMiB) && totalMiB > 0 &&
    Number.isSafeInteger(availableMiB) && availableMiB >= 0 && availableMiB <= totalMiB;
  const seconds = Number.isSafeInteger(uptimeSeconds) && uptimeSeconds >= 0 ? uptimeSeconds : null;
  return {
    cpu: percent(message.cpu), ram: percent(message.ram),
    memory: memory ? ((totalMiB - availableMiB) / 1024).toFixed(1) + ' of ' + (totalMiB / 1024).toFixed(1) + ' GiB' : 'Unavailable',
    uptime: seconds === null ? 'Unavailable' : Math.floor(seconds / 3600) + 'h ' + Math.floor(seconds % 3600 / 60) + 'm'
  };
}

export function plot(samples, value) {
  if (value === null) samples.length = 0;
  else samples.push(value);
  if (samples.length > 30) samples.shift();
  return samples.map((v, i) => (i ? 'L' : 'M') + (30 - samples.length + i) * 3 + ' ' + (21 - v / 5)).join(' ');
}

export function monitor({ desktop, $, refresh }) {
  if (!desktop) return () => [];
  const samples = { cpu: [], ram: [] };
  let report = [];
  let interval;
  desktop.addEventListener('message', event => {
    const data = readResources(event.data);
    if (!data) return;
    $('#resources').hidden = false;
    for (const key of ['cpu', 'ram']) {
      const value = data[key];
      $('#' + key + '-value').textContent = value === null ? '—' : value + '%';
      $('#' + key + '-line').setAttribute('d', plot(samples[key], value));
    }
    report = [
      ['Processor load', data.cpu === null ? 'Waiting for samples' : data.cpu + '%'],
      ['Memory in use', data.memory],
      ['Windows uptime', data.uptime]
    ];
    if ($('#system').open) refresh();
  });
  function sample() {
    try { desktop.postMessage({ type: 'sample-resources' }); }
    catch { clearInterval(interval); $('#resources').hidden = true; report = []; }
  }
  function resume() {
    clearInterval(interval);
    if (document.hidden) return;
    interval = setInterval(sample, 2500);
    sample();
  }
  document.addEventListener('visibilitychange', resume);
  resume();
  return () => report;
}
