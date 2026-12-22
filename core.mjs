// The same canvas renderer drives the desktop, the web dashboard and cover artwork.
const { PI, sin, cos } = Math;
const tau = 2 * PI;
const themes = {
  ion: ['#60f8ff', '#009dff', '#125fff', '#ffb452', '#d2ffff'],
  ember: ['#ffda88', '#ff8529', '#ec334a', '#79fff4', '#fff8d8'],
  violet: ['#dbc1ff', '#9365ff', '#346aff', '#6ef0ff', '#fff5ff'],
  sakura: ['#ffb1e0', '#ff439d', '#a13cff', '#ffcb82', '#fff1fc']
};

function sequence(seed) {
  return () => {
    seed = Math.imul(1664525, seed) + 1013904223 >>> 0;
    return seed / 4294967296;
  };
}

function light(ctx, x, y, radius, color, strength) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(0.35, color + '64');
  gradient.addColorStop(1, color + '00');
  ctx.globalAlpha = strength;
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function arc(ctx, r, a, b, color, alpha, width = 1) {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.arc(0, 0, r, a, b);
  ctx.stroke();
}

// Draw the fixed instrument scale just once, at the display's pixel density.
export function drawScale(ctx, theme) {
  const [ice, blue, indigo, gold] = themes[theme];
  const random = sequence(57);
  ctx.save();
  light(ctx, 0, 0, 314, blue, 0.18);
  light(ctx, 0, 0, 223, indigo, 0.21);
  for (let i = 0; i < 1450; i++) {
    const angle = random() * tau;
    const r = 149 + random() ** 2 * 152;
    const size = 0.4 + random() ** 3 * 1.4;
    ctx.fillStyle = i % 11 ? ice : gold;
    ctx.globalAlpha = random() * (1 - (r - 149) / 160) * 0.9;
    ctx.fillRect(r * cos(angle), r * sin(angle), size, size);
  }
  for (const r of [184, 197, 200, 219, 241, 266, 283]) {
    arc(ctx, r, 0, tau, ice, r === 241 ? 0.36 : 0.16, 0.8);
  }
  for (let i = 0; i < 240; i++) {
    const major = i % 10 === 0;
    ctx.fillStyle = ice;
    ctx.globalAlpha = major ? 0.9 : 0.47;
    ctx.fillRect(-0.6, -237, major ? 1.6 : 1, major ? 12 : i % 2 ? 4 : 7);
    if (i % 5 === 0) {
      ctx.globalAlpha = 0.4;
      ctx.fillRect(-0.5, -273, 1, 5);
    }
    ctx.rotate(tau / 240);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '10px monospace';
  for (let i = 0; i < 12; i++) {
    const a = i * PI / 6 - PI / 2;
    ctx.globalAlpha = 0.74;
    ctx.fillStyle = ice;
    ctx.fillText(String(i * 30).padStart(3, '0'), 254 * cos(a), 254 * sin(a));
  }
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = gold;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(-5, -289);
    ctx.lineTo(0, -281);
    ctx.lineTo(5, -289);
    ctx.fill();
    arc(ctx, 272, 0.09, 0.45, ice, 0.66, 1.5);
    arc(ctx, 272, 0.47, 0.51, ice, 0.95, 1.5);
    arc(ctx, 272, 0.95, 1.26, blue, 0.58, 1.5);
    arc(ctx, 266, 0.52, 0.83, ice, 0.55);
    ctx.rotate(PI / 2);
  }
  ctx.restore();
}

function gyroscope(ctx, t, ice, blue, gold) {
  ctx.save();
  ctx.rotate(t * 0.08);
  for (let i = 0; i < 3; i++) {
    ctx.rotate(tau / 3);
    arc(ctx, 211, 0.01, 1.35, blue, 0.26, 7);
    arc(ctx, 214, 0.01, 0.51, ice, 0.89, 2);
    arc(ctx, 211, 1.06, 1.35, ice, 0.95, 5);
    arc(ctx, 211, 1.38, 1.42, ice, 0.95, 5);
    arc(ctx, 211, 1.45, 1.49, ice, 0.95, 5);
    arc(ctx, 207, 1.55, 1.84, gold, 1, 2);
    ctx.setLineDash([1.5, 3.5]);
    arc(ctx, 192, 0.24, 1.98, ice, 0.72, 4);
    ctx.setLineDash([]);
    light(ctx, 211 * cos(1.06), 211 * sin(1.06), 28, ice, 0.56);
  }
  ctx.rotate(-t * 0.19);
  for (let i = 0; i < 2; i++) {
    ctx.rotate(PI);
    arc(ctx, 279, -0.8, -0.51, gold, 0.96, 2);
    arc(ctx, 279, -0.49, -0.43, gold, 0.92, 2);
    arc(ctx, 279, 0.17, 0.75, ice, 0.36);
    ctx.fillStyle = ice;
    ctx.globalAlpha = 1;
    ctx.fillRect(279 * cos(0.17) - 2, 279 * sin(0.17) - 2, 4, 4);
  }
  ctx.restore();
}

// Project a rotating spherical lattice. Latitude ripples respond to the local audio envelope.
function sphere(ctx, t, level, palette, efficient) {
  const [ice, blue, indigo, , white] = palette;
  const radius = 158 + 3 * sin(t * 0.9) + 8 * level;
  const turn = t * 0.15;
  const tilt = 0.33 * cos(t * 0.32);
  const c = cos(tilt), s = sin(tilt);
  const rows = efficient ? 54 : 82, cols = efficient ? 100 : 152;
  const rotation = new Float64Array((cols + 1) * 6);
  // All latitudes share each longitude. Compute the rotating basis once per frame.
  for (let j = 0; j <= cols; j++) {
    const angle = tau * j / cols + turn;
    const p = j * 6;
    rotation[p] = sin(angle);
    rotation[p + 1] = cos(angle);
    rotation[p + 2] = cos(angle * 4 + 1.2 * t);
    rotation[p + 3] = sin(angle * 4 + 1.2 * t);
    rotation[p + 4] = sin(7 * angle - t);
    rotation[p + 5] = cos(7 * angle - t);
  }
  let fill, alpha;
  ctx.save();
  ctx.rotate(-0.25 + 0.1 * sin(t * 0.28));
  light(ctx, 0, 0, 192, blue, 0.22);
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, radius + 24);
  for (const [stop, color] of [[0, indigo+'20'], [0.6, indigo+'06'], [0.82, blue+'3b'],
    [0.866, ice+'52'], [0.89, blue+'35'], [1, blue+'00']]) halo.addColorStop(stop, color);
  ctx.globalAlpha = 1;
  ctx.fillStyle = halo;
  ctx.fillRect(-210, -210, 420, 420);
  for (let i = 1; i < rows; i++) {
    const lat = (i / rows - 0.5) * PI;
    const band = cos(lat);
    const y = sin(lat);
    const ripple = 2.4 * cos(6 * lat - t * 0.74);
    const rx = cos(ripple), ry = sin(ripple);
    const lx = cos(11 * lat) * .5, ly = sin(11 * lat) * .5;
    alpha = -1;
    ctx.beginPath();
    for (let j = 0; j <= cols; j++) {
      const p = j * 6;
      const wave = rotation[p + 2] * rx - rotation[p + 3] * ry + rotation[p + 4] * lx + rotation[p + 5] * ly;
      const r = radius + band * (5.5 + 6 * level) * wave;
      const z = band * rotation[p];
      const py = y + band * 0.064 * wave;
      const depth = z * c + py * s;
      const px = r * band * rotation[p + 1];
      const v = r * (py * c - z * s);
      ctx.lineTo(px, v);
      if (j === cols) continue;
      const size = (depth > 0 ? 1.2 : 0.6) + (i * j % 19 === 2 ? 1.3 : 0);
      const color = depth < 0 ? blue : i % 7 ? ice : white;
      const opacity = (depth > 0 ? 0.74 : 0.32) * (0.32 + 0.68 * band);
      if (color !== fill) ctx.fillStyle = fill = color;
      if (opacity !== alpha) ctx.globalAlpha = alpha = opacity;
      const dot = efficient ? size * 1.35 : size;
      ctx.fillRect(px, v, dot, dot);
    }
    ctx.strokeStyle = i % 5 ? blue : ice;
    ctx.lineWidth = 0.65;
    ctx.globalAlpha = 0.28 * band;
    ctx.stroke();
  }
  // Fine, drifting filaments form brighter folds across the particle shell.
  for (let k = 0; k < 3; k++) {
    ctx.rotate(k === 0 ? 0.22 : 1.1);
    for (let i = -10; i <= 10; i += efficient ? 2 : 1) {
      ctx.beginPath();
      for (let j = 0; j <= 120; j++) {
        const a = PI * j / 120;
        const x = cos(a);
        const displacement = sin(4.5 * x + t * 0.6 + k * 2 + i * 0.046);
        ctx.lineTo(x * radius, sin(a) * ((36 + 16 * level) * displacement + i * 2.5));
      }
      ctx.strokeStyle = i % 6 ? blue : white;
      ctx.globalAlpha = k === 0 ? 0.4 : 0.19;
      ctx.lineWidth = i === 0 ? 1.45 : 0.65;
      ctx.stroke();
    }
  }
  for (let i = 0; i < 7; i++) {
    const a = tau * i / 7 + turn;
    const x = radius * cos(a), y = radius * sin(a);
    light(ctx, x, y, 50, blue, 0.58);
    light(ctx, x, y, 17, ice, 0.95);
    light(ctx, x, y, 5, white, 1);
  }
  ctx.restore();
  light(ctx, 0, 0, 86 + level * 40, blue, 0.55);
  light(ctx, 0, 0, 36 + level * 17, ice, 0.64);
  light(ctx, 0, 0, 10 + level * 7, white, 0.97);
}

export function drawCore(ctx, t, theme, level, efficient = false) {
  const palette = themes[theme];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  gyroscope(ctx, t, palette[0], palette[1], palette[3]);
  sphere(ctx, t, level, palette, efficient);
  ctx.restore();
}

// The outer ring shows remaining time. It is independent of the microphone
// level and the animation clock, including when motion is disabled.
export function drawTimerTrack(ctx, theme, track) {
  if (!track || !Number.isFinite(track.fraction)) return;
  const [ice, blue, , gold, white] = themes[theme];
  const color = track.paused ? gold : track.rest ? blue : ice;
  const start = -PI / 2;
  const end = start + tau * Math.max(0, Math.min(1, track.fraction));
  const radius = 293;
  const step = tau * radius / 60;
  ctx.save();
  ctx.setLineDash([step - 5, 5]);
  arc(ctx, radius, start, start + tau, ice, 0.13, 4);
  arc(ctx, radius, start, end, color, 0.92, 4);
  ctx.setLineDash([]);
  arc(ctx, radius, start, end, color, 0.13, 10);
  const x = radius * cos(end), y = radius * sin(end);
  light(ctx, x, y, 14, color, 0.96);
  light(ctx, x, y, 6, white, 1);
  ctx.restore();
}

export function mountCore(canvas, getLevel) {
  const context = canvas.getContext('2d');
  if (!context) return { appearance() {}, countdown() {}, covered() {} };
  const scale = document.createElement('canvas');
  const scaleContext = scale.getContext('2d');
  let frameId, last = -Infinity, time = 0, theme, motion, economy = false, visible = true;
  let compact = false, obscured = false, track = null;
  function paint(now) {
    if (!theme || !visible || document.hidden) return;
    if (motion && !obscured) frameId = requestAnimationFrame(paint);
    const efficient = economy || compact;
    const fps = compact ? 12 : efficient ? 15 : 30;
    if (now - last < 1000 / fps - 1) return;
    if (motion) time += Math.min(100, now - last) / 1000;
    last = now;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(scale, 0, 0);
    context.save();
    context.translate(canvas.width / 2, canvas.height / 2);
    context.scale(canvas.width / 600, canvas.height / 600);
    drawCore(context, time, theme, motion ? getLevel() : 0, efficient);
    drawTimerTrack(context, theme, track);
    context.restore();
  }
  function refresh() {
    cancelAnimationFrame(frameId);
    if (!visible || document.hidden) return;
    last = -Infinity;
    paint(performance.now());
  }
  function resize() {
    if (!theme) return;
    compact = canvas.clientWidth < 220;
    const limit = compact ? 360 : economy ? 540 : 1080;
    const width = Math.max(1, Math.min(limit, Math.round(canvas.clientWidth * devicePixelRatio)));
    canvas.width = canvas.height = scale.width = scale.height = width;
    scaleContext.setTransform(width / 600, 0, 0, width / 600, width / 2, width / 2);
    drawScale(scaleContext, theme);
    refresh();
  }
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; refresh(); }).observe(canvas);
  document.addEventListener('visibilitychange', refresh);
  return {
    appearance(palette, animate, lowPower = false) {
      theme = palette;
      economy = lowPower;
      motion = animate;
      resize();
    },
    countdown(value) {
      track = value;
      if (theme && !motion && !obscured) refresh();
    },
    covered(open) {
      if (obscured === open) return;
      obscured = open;
      if (open) cancelAnimationFrame(frameId);
      else refresh();
    }
  };
}
