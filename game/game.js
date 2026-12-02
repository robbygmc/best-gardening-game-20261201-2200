'use strict';
// Verdant Vale — a season in the garden.
// One spring season (28 days): plant seeds, water every day, harvest ripe crops,
// sell them at the market stall, and finish the season's goals before the last day.
// Everything is drawn with canvas shapes; sounds are WebAudio synths. No network, no assets.

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const W = 1280, H = 800;

// ---------- deterministic decor rng ----------
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const decorRnd = mulberry(20261201);
const grassTufts = [];
for (let i = 0; i < 260; i++) grassTufts.push({ x: decorRnd() * W, y: 300 + decorRnd() * 500, s: 0.6 + decorRnd() * 0.9, p: decorRnd() * 6.28 });
const wildFlowers = [];
for (let i = 0; i < 46; i++) wildFlowers.push({ x: decorRnd() * W, y: 330 + decorRnd() * 440, c: ['#ff8fab', '#ffd166', '#c77dff', '#ffffff'][i % 4], p: decorRnd() * 6.28 });
const clouds = [];
for (let i = 0; i < 7; i++) clouds.push({ x: decorRnd() * W, y: 26 + decorRnd() * 90, s: 0.7 + decorRnd() * 0.9, v: 4 + decorRnd() * 7 });

// ---------- crops ----------
const CROPS = {
  carrot:    { name: 'Carrot',    days: 3, seedCost: 4,  sell: 10, leaf: '#3f9e4d', fruit: '#f4842b', emoji: '🥕' },
  tomato:    { name: 'Tomato',    days: 4, seedCost: 6,  sell: 16, leaf: '#2e7d32', fruit: '#e63946', emoji: '🍅' },
  berry:     { name: 'Berry',     days: 4, seedCost: 7,  sell: 19, leaf: '#43a047', fruit: '#7b2cbf', emoji: '🫐' },
  sunflower: { name: 'Sunflower', days: 5, seedCost: 8,  sell: 24, leaf: '#558b2f', fruit: '#ffc300', emoji: '🌻' },
  pumpkin:   { name: 'Pumpkin',   days: 6, seedCost: 10, sell: 34, leaf: '#33691e', fruit: '#fb8500', emoji: '🎃' },
};
const CROP_KEYS = Object.keys(CROPS);
const SEASON_DAYS = 28;

// weather per day is fixed for the season (shown on the calendar)
const weatherRnd = mulberry(777);
const WEATHER = [];
for (let d = 0; d < SEASON_DAYS; d++) {
  const r = weatherRnd();
  WEATHER.push(r < 0.24 ? 'rain' : (r < 0.55 ? 'sun' : 'cloud'));
}

// ---------- state ----------
const COLS = 5, ROWS = 4;
const state = {
  screen: 'title', // title | play | calendar | end
  day: 1,
  coins: 40,
  tool: 'carrot', // crop key | 'water' | 'harvest' | 'clear'
  seeds: { carrot: 6, tomato: 3, berry: 2, sunflower: 2, pumpkin: 1 },
  basket: { carrot: 0, tomato: 0, berry: 0, sunflower: 0, pumpkin: 0 },
  beds: [],
  message: '',
  messageT: 0,
  sold: 0,
  harvested: 0,
  muted: false,
  time: 0,
  hoverBed: -1,
  gardenerX: 948,
  gardenerTargetX: 948,
  watering: 0,
  particles: [],
  floaters: [],
  butterflies: [{ x: 300, y: 260, p: 0 }, { x: 760, y: 210, p: 2.1 }, { x: 1050, y: 300, p: 4.2 }],
};
for (let i = 0; i < COLS * ROWS; i++) state.beds.push(null);

// bed geometry
const BED_W = 150, BED_H = 84, BED_GAP_X = 18, BED_GAP_Y = 12;
const GRID_X = 70, GRID_Y = 296;
function bedRect(i) {
  const c = i % COLS, r = Math.floor(i / COLS);
  return { x: GRID_X + c * (BED_W + BED_GAP_X), y: GRID_Y + r * (BED_H + BED_GAP_Y), w: BED_W, h: BED_H };
}

// ---------- sound (tiny synth) ----------
let audioCtx = null;
function beep(freq, dur, type, gain) {
  if (state.muted) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(gain || 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t); o.stop(t + dur);
  } catch (e) { /* audio is optional */ }
}
const sfx = {
  plant: () => { beep(320, 0.09, 'triangle'); beep(480, 0.07, 'sine', 0.05); },
  water: () => { beep(700, 0.16, 'sine', 0.05); beep(520, 0.2, 'sine', 0.04); },
  harvest: () => { beep(660, 0.08, 'triangle'); beep(880, 0.12, 'triangle', 0.06); },
  coin: () => { beep(990, 0.07, 'square', 0.04); beep(1320, 0.1, 'square', 0.03); },
  error: () => beep(160, 0.12, 'sawtooth', 0.05),
  day: () => { beep(523, 0.12, 'sine'); beep(659, 0.12, 'sine'); beep(784, 0.18, 'sine'); },
};

// ---------- helpers ----------
function say(msg) { state.message = msg; state.messageT = 3.2; }
function stageOf(bed) {
  if (!bed) return -1;
  const need = CROPS[bed.crop].days;
  if (bed.age >= need) return 3; // ripe
  if (bed.age >= Math.ceil(need * 0.55)) return 2;
  if (bed.age >= 1) return 1;
  return 0; // seed
}
function addParticles(x, y, n, color, kind) {
  for (let i = 0; i < n; i++) {
    state.particles.push({
      x: x + (Math.random() - 0.5) * 40, y: y + (Math.random() - 0.5) * 16,
      vx: (Math.random() - 0.5) * 30, vy: kind === 'drop' ? 130 + Math.random() * 90 : -26 - Math.random() * 30,
      life: 0, max: kind === 'drop' ? 0.55 : 0.9, color, kind, s: 2 + Math.random() * 3,
    });
  }
}
function addFloater(x, y, text, color) {
  state.floaters.push({ x, y, text, color: color || '#fff', life: 0 });
}

// ---------- actions ----------
function useToolOnBed(i) {
  const bed = state.beds[i];
  const r = bedRect(i);
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  state.gardenerTargetX = Math.min(948, r.x + r.w + 30);
  if (CROP_KEYS.includes(state.tool)) {
    if (bed) { say('That bed is already planted.'); sfx.error(); return; }
    if (state.seeds[state.tool] <= 0) { say('No ' + CROPS[state.tool].name + ' seeds left — buy more at the stall.'); sfx.error(); return; }
    state.seeds[state.tool]--;
    state.beds[i] = { crop: state.tool, age: 0, watered: false, dryDays: 0 };
    addParticles(cx, cy, 8, '#8d6e63', 'puff');
    say(CROPS[state.tool].name + ' planted. Water it today!');
    sfx.plant();
  } else if (state.tool === 'water') {
    if (!bed) { say('Nothing to water there yet.'); return; }
    if (bed.watered) { say('Already watered today.'); return; }
    bed.watered = true; bed.dryDays = 0;
    state.watering = 0.7;
    addParticles(cx, cy - 26, 22, '#4dabf7', 'drop');
    say('Watered. It will grow tonight.');
    sfx.water();
  } else if (state.tool === 'harvest') {
    if (!bed) { say('Nothing to harvest there.'); return; }
    if (stageOf(bed) < 3) { say(CROPS[bed.crop].name + ' is not ripe yet.'); sfx.error(); return; }
    if (bed.crop === 'pumpkin') state._grewPumpkin = true;
    state.basket[bed.crop]++;
    state.harvested++;
    addParticles(cx, cy - 10, 14, '#ffd166', 'spark');
    addFloater(cx, cy - 34, '+1 ' + CROPS[bed.crop].emoji, '#fff3b0');
    state.beds[i] = null;
    say('Harvested! Sell it at the stall for coins.');
    sfx.harvest();
  } else if (state.tool === 'clear') {
    if (!bed) return;
    state.beds[i] = null;
    addParticles(cx, cy, 8, '#a1887f', 'puff');
    say('Bed cleared.');
    sfx.plant();
  }
}

function nextDay() {
  if (state.day >= SEASON_DAYS) { state.screen = 'end'; return; }
  state.day++;
  const w = WEATHER[state.day - 1];
  for (const bed of state.beds) {
    if (!bed) continue;
    if (bed.watered || w === 'rain') { bed.age++; bed.dryDays = 0; }
    else {
      bed.dryDays++;
      if (bed.dryDays >= 2 && bed.age > 0) bed.age--; // wilting setback
    }
    bed.watered = false;
  }
  say(w === 'rain' ? 'Day ' + state.day + ' — rain watered everything!' : 'Day ' + state.day + ' of spring. Water your crops!');
  sfx.day();
  if (state.day >= SEASON_DAYS) setTimeout(() => { if (state.screen === 'play') state.screen = 'end'; }, 400);
}

// the stall pays a little more or less each day; the calendar hints at busy days
function priceMult(day) {
  const r = mulberry(4000 + day)();
  return r < 0.2 ? 1.3 : (r < 0.45 ? 1.15 : (r < 0.8 ? 1.0 : 0.85));
}
function basketValue() {
  let v = 0;
  for (const k of CROP_KEYS) v += state.basket[k] * CROPS[k].sell;
  return Math.round(v * priceMult(state.day));
}
function sellBasket() {
  const v = basketValue();
  if (v <= 0) { say('Your basket is empty.'); sfx.error(); return; }
  state.coins += v; state.sold += v;
  for (const k of CROP_KEYS) state.basket[k] = 0;
  addFloater(1110, 300, '+' + v + ' coins', '#ffe066');
  say('Sold the harvest for ' + v + ' coins.');
  sfx.coin();
}
function buySeed(key) {
  const c = CROPS[key];
  if (state.coins < c.seedCost) { say('Not enough coins for ' + c.name + ' seeds.'); sfx.error(); return; }
  state.coins -= c.seedCost; state.seeds[key]++;
  say('Bought 1 ' + c.name + ' seed.');
  sfx.coin();
}

// ---------- drawing ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align, weight) {
  ctx.font = (weight || '600') + ' ' + size + 'px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function drawSky() {
  const w = WEATHER[state.day - 1];
  const g = ctx.createLinearGradient(0, 0, 0, 340);
  if (w === 'rain') { g.addColorStop(0, '#7d94a8'); g.addColorStop(1, '#b9c9d4'); }
  else if (w === 'cloud') { g.addColorStop(0, '#8fc3e8'); g.addColorStop(1, '#cfe8f7'); }
  else { g.addColorStop(0, '#5db3ec'); g.addColorStop(1, '#cdeffd'); }
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 340);
  // sun
  if (w !== 'rain') {
    const sg = ctx.createRadialGradient(1120, 78, 8, 1120, 78, 90);
    sg.addColorStop(0, 'rgba(255,236,160,0.95)'); sg.addColorStop(1, 'rgba(255,236,160,0)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(1120, 78, 90, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#ffd93b'; ctx.beginPath(); ctx.arc(1120, 78, 34, 0, 6.29); ctx.fill();
  }
  // clouds
  ctx.fillStyle = w === 'rain' ? 'rgba(120,135,150,0.9)' : 'rgba(255,255,255,0.92)';
  for (const c of clouds) {
    const x = ((c.x + state.time * c.v) % (W + 260)) - 130;
    ctx.beginPath();
    ctx.arc(x, c.y, 26 * c.s, 0, 6.29); ctx.arc(x + 30 * c.s, c.y + 4, 20 * c.s, 0, 6.29); ctx.arc(x - 30 * c.s, c.y + 5, 18 * c.s, 0, 6.29);
    ctx.fill();
  }
  // hills
  ctx.fillStyle = '#8fce7a';
  ctx.beginPath(); ctx.moveTo(0, 300);
  ctx.quadraticCurveTo(240, 210, 520, 290); ctx.quadraticCurveTo(820, 350, 1280, 260);
  ctx.lineTo(1280, 340); ctx.lineTo(0, 340); ctx.fill();
  ctx.fillStyle = '#79bd63';
  ctx.beginPath(); ctx.moveTo(0, 330);
  ctx.quadraticCurveTo(360, 270, 720, 325); ctx.quadraticCurveTo(1020, 365, 1280, 320);
  ctx.lineTo(1280, 360); ctx.lineTo(0, 360); ctx.fill();
  // ground
  const gg = ctx.createLinearGradient(0, 330, 0, H);
  gg.addColorStop(0, '#6fbf57'); gg.addColorStop(1, '#4e9a3d');
  ctx.fillStyle = gg; ctx.fillRect(0, 340, W, H - 340);
  // trees
  drawTree(46, 300, 1.15); drawTree(1228, 292, 1.3); drawTree(980, 306, 0.8);
  // fence
  ctx.fillStyle = '#a9743f';
  for (let x = 8; x < W; x += 42) { ctx.fillRect(x, 316, 9, 34); }
  ctx.fillRect(0, 324, W, 6); ctx.fillRect(0, 338, W, 6);
  // grass + flowers
  ctx.strokeStyle = 'rgba(46,110,40,0.55)'; ctx.lineWidth = 2;
  for (const t of grassTufts) {
    const sway = Math.sin(state.time * 1.6 + t.p) * 2;
    ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(t.x + sway, t.y - 9 * t.s); ctx.stroke();
  }
  for (const f of wildFlowers) {
    ctx.fillStyle = f.c;
    ctx.beginPath(); ctx.arc(f.x, f.y, 3.2, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#fff8c9'; ctx.beginPath(); ctx.arc(f.x, f.y, 1.3, 0, 6.29); ctx.fill();
  }
  if (w === 'rain') {
    ctx.strokeStyle = 'rgba(90,140,190,0.5)'; ctx.lineWidth = 1.6;
    for (let i = 0; i < 90; i++) {
      const x = ((i * 137 + state.time * 420) % W), y = ((i * 89 + state.time * 560) % 560);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 16); ctx.stroke();
    }
  }
}
function drawTree(x, y, s) {
  ctx.fillStyle = '#7a4a21'; ctx.fillRect(x - 6 * s, y - 46 * s, 12 * s, 50 * s);
  ctx.fillStyle = '#3e8e41';
  ctx.beginPath(); ctx.arc(x, y - 78 * s, 38 * s, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#4caf50';
  ctx.beginPath(); ctx.arc(x - 24 * s, y - 58 * s, 26 * s, 0, 6.29); ctx.arc(x + 24 * s, y - 58 * s, 26 * s, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#e63946';
  for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(x - 20 * s + i * 11 * s, y - 70 * s + (i % 2) * 14 * s, 3.4 * s, 0, 6.29); ctx.fill(); }
}

function drawCrop(bed, cx, cy) {
  const c = CROPS[bed.crop];
  const st = stageOf(bed);
  const wilt = bed.dryDays > 0 && !bed.watered;
  const leaf = wilt ? '#9a9a5b' : c.leaf;
  if (st === 0) {
    ctx.fillStyle = '#5d4037';
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(cx + i * 22, cy + 8, 4, 0, 6.29); ctx.fill(); }
    ctx.fillStyle = leaf;
    ctx.beginPath(); ctx.arc(cx, cy + 2, 3, 0, 6.29); ctx.fill();
    return;
  }
  const hgt = [0, 16, 30, 44][st];
  ctx.strokeStyle = leaf; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(cx, cy + 12); ctx.lineTo(cx, cy + 12 - hgt); ctx.stroke();
  ctx.fillStyle = leaf;
  const leaves = st === 1 ? 2 : 4;
  for (let i = 0; i < leaves; i++) {
    const ly = cy + 8 - (hgt * (i + 1)) / (leaves + 1);
    const side = i % 2 === 0 ? -1 : 1;
    ctx.beginPath(); ctx.ellipse(cx + side * 10, ly, 10, 5, side * 0.6, 0, 6.29); ctx.fill();
  }
  if (st >= 2) {
    ctx.fillStyle = c.fruit;
    const n = st === 3 ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const fx = cx + (i - 1) * 13, fy = cy + 2 - hgt * 0.55 + (i % 2) * 7;
      if (bed.crop === 'sunflower') {
        ctx.fillStyle = '#ffc300';
        for (let p = 0; p < 8; p++) { const a = p * 0.785; ctx.beginPath(); ctx.ellipse(fx + Math.cos(a) * 8, fy + Math.sin(a) * 8, 5, 3, a, 0, 6.29); ctx.fill(); }
        ctx.fillStyle = '#6d4c41'; ctx.beginPath(); ctx.arc(fx, fy, 5.5, 0, 6.29); ctx.fill();
      } else if (bed.crop === 'carrot') {
        ctx.fillStyle = '#f4842b';
        ctx.beginPath(); ctx.moveTo(fx - 5, fy); ctx.lineTo(fx + 5, fy); ctx.lineTo(fx, fy + 13); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(fx, fy, st === 3 ? 7 : 4.5, 0, 6.29); ctx.fill();
      }
    }
  }
  if (st === 3) {
    const pulse = 0.6 + Math.sin(state.time * 4 + cx) * 0.25;
    ctx.fillStyle = 'rgba(255,230,120,' + pulse + ')';
    ctx.beginPath(); ctx.arc(cx + 16, cy - hgt - 4, 3, 0, 6.29); ctx.fill();
    text('RIPE', cx, cy - hgt - 16, 11, '#fff3b0', 'center', '800');
  }
}

function drawBeds() {
  for (let i = 0; i < state.beds.length; i++) {
    const r = bedRect(i);
    const bed = state.beds[i];
    // soil mound
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    rr(r.x + 3, r.y + 8, r.w, r.h, 16); ctx.fill();
    const sg = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
    sg.addColorStop(0, bed && bed.watered ? '#6d4c41' : '#8a6248');
    sg.addColorStop(1, bed && bed.watered ? '#54382c' : '#6f4c33');
    ctx.fillStyle = sg; rr(r.x, r.y, r.w, r.h, 16); ctx.fill();
    ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 3; rr(r.x, r.y, r.w, r.h, 16); ctx.stroke();
    // furrows
    ctx.strokeStyle = 'rgba(60,38,24,0.5)'; ctx.lineWidth = 3;
    for (let f = 0; f < 3; f++) {
      ctx.beginPath(); ctx.moveTo(r.x + 14, r.y + 24 + f * 22); ctx.lineTo(r.x + r.w - 14, r.y + 24 + f * 22); ctx.stroke();
    }
    if (i === state.hoverBed && state.screen === 'play') {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3;
      rr(r.x - 3, r.y - 3, r.w + 6, r.h + 6, 18); ctx.stroke();
    }
    if (bed) {
      drawCrop(bed, r.x + r.w / 2 - 26, r.y + r.h / 2);
      drawCrop(bed, r.x + r.w / 2 + 26, r.y + r.h / 2 + 6);
      // growth bar
      const need = CROPS[bed.crop].days;
      const p = Math.min(1, bed.age / need);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; rr(r.x + 18, r.y + r.h - 14, r.w - 36, 7, 4); ctx.fill();
      ctx.fillStyle = p >= 1 ? '#ffd93b' : '#7ee787'; rr(r.x + 18, r.y + r.h - 14, (r.w - 36) * p, 7, 4); ctx.fill();
      if (!bed.watered && WEATHER[state.day - 1] !== 'rain') text('💧', r.x + r.w - 16, r.y + 16, 15, '#bfe3ff', 'center');
    } else {
      text('empty bed', r.x + r.w / 2, r.y + r.h / 2, 13, 'rgba(255,255,255,0.55)', 'center');
    }
  }
}

function drawGardener() {
  const x = state.gardenerX, y = 560;
  const bob = Math.sin(state.time * 2.2) * 2;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(x, y + 66, 30, 8, 0, 0, 6.29); ctx.fill();
  // legs + boots
  ctx.fillStyle = '#5b7fa6'; ctx.fillRect(x - 14, y + 30 + bob, 11, 30); ctx.fillRect(x + 4, y + 30 + bob, 11, 30);
  ctx.fillStyle = '#6d4c41'; ctx.fillRect(x - 16, y + 58 + bob, 15, 8); ctx.fillRect(x + 2, y + 58 + bob, 15, 8);
  // body (overalls + shirt)
  ctx.fillStyle = '#f2c14e'; rr(x - 20, y - 12 + bob, 40, 26, 8); ctx.fill();
  ctx.fillStyle = '#5b7fa6'; rr(x - 19, y + 8 + bob, 38, 28, 6); ctx.fill();
  // head + straw hat
  ctx.fillStyle = '#ffcf9e'; ctx.beginPath(); ctx.arc(x, y - 26 + bob, 15, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#e8c766'; ctx.beginPath(); ctx.ellipse(x, y - 36 + bob, 26, 7, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#d9a441'; rr(x - 13, y - 48 + bob, 26, 12, 6); ctx.fill();
  ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(x - 5, y - 26 + bob, 2, 0, 6.29); ctx.arc(x + 6, y - 26 + bob, 2, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#333'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(x + 1, y - 20 + bob, 5, 0.2, 2.8); ctx.stroke();
  // arm + tool in hand
  const tilt = state.watering > 0 ? -0.5 : 0.15;
  ctx.strokeStyle = '#ffcf9e'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(x - 18, y - 4 + bob); ctx.lineTo(x - 34, y + 14 + bob); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 18, y - 4 + bob); ctx.lineTo(x + 36, y + 10 + bob); ctx.stroke();
  drawToolInHand(x + 40, y + 14 + bob, tilt);
}
function drawToolInHand(x, y, tilt) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
  if (state.tool === 'water') {
    // watering can
    ctx.fillStyle = '#4dabf7'; rr(-16, -8, 32, 22, 6); ctx.fill();
    ctx.fillStyle = '#2f7fc4'; ctx.fillRect(-16, -14, 20, 7);
    ctx.strokeStyle = '#2f7fc4'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(14, 2); ctx.lineTo(30, -8); ctx.stroke();
    ctx.fillStyle = '#2f7fc4'; ctx.beginPath(); ctx.arc(32, -9, 5, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#1c5d94'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-2, -14, 9, 3.4, 6.1); ctx.stroke();
  } else if (state.tool === 'harvest') {
    ctx.fillStyle = '#b07d48'; rr(-18, -4, 36, 20, 5); ctx.fill();
    ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, -4, 15, 3.3, 6.1); ctx.stroke();
    ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.arc(-7, -6, 5, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#f4842b'; ctx.beginPath(); ctx.arc(6, -7, 5, 0, 6.29); ctx.fill();
  } else if (state.tool === 'clear') {
    ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(-6, 12); ctx.lineTo(10, -12); ctx.stroke();
    ctx.fillStyle = '#adb5bd'; ctx.beginPath(); ctx.moveTo(10, -12); ctx.lineTo(20, -6); ctx.lineTo(12, 2); ctx.fill();
  } else {
    // seed packet
    ctx.fillStyle = '#fff8e1'; rr(-11, -14, 22, 28, 3); ctx.fill();
    ctx.strokeStyle = '#d9a441'; ctx.lineWidth = 2; rr(-11, -14, 22, 28, 3); ctx.stroke();
    text(CROPS[state.tool].emoji, 0, 1, 15, '#333', 'center');
  }
  ctx.restore();
}

// ---------- HUD ----------
function drawTopBar() {
  ctx.fillStyle = 'rgba(24,44,22,0.88)'; rr(14, 12, W - 28, 62, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; rr(14, 12, W - 28, 62, 14); ctx.stroke();
  text('🌻 Verdant Vale', 32, 43, 24, '#eaffea', 'left', '800');
  const w = WEATHER[state.day - 1];
  const wTxt = w === 'rain' ? '🌧 Rainy' : (w === 'sun' ? '☀ Sunny' : '⛅ Cloudy');
  text('Spring · Day ' + state.day + ' / ' + SEASON_DAYS, 330, 34, 19, '#fff', 'left', '700');
  text(wTxt + ' today', 330, 57, 14, '#cfe8c9', 'left');
  // season progress
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(560, 34, 240, 12, 6); ctx.fill();
  ctx.fillStyle = '#ffd93b'; rr(560, 34, 240 * (state.day / SEASON_DAYS), 12, 6); ctx.fill();
  text('season', 560, 60, 12, '#cfe8c9', 'left');
  text('🪙 ' + state.coins + ' coins', 840, 43, 20, '#ffe066', 'left', '800');
  text('🧺 basket ' + basketValue() + 'c', 1010, 43, 17, '#fff', 'left', '700');
}

const TOOLBAR = [
  ...CROP_KEYS.map((k) => ({ id: k, label: CROPS[k].emoji + ' ' + CROPS[k].name })),
  { id: 'water', label: '💧 Water' },
  { id: 'harvest', label: '🧺 Harvest' },
  { id: 'clear', label: '🪓 Clear' },
];
function toolRect(i) { return { x: 24 + i * 118, y: 706, w: 110, h: 76 }; }
function drawToolbar() {
  ctx.fillStyle = 'rgba(24,44,22,0.88)'; rr(14, 696, 968, 92, 14); ctx.fill();
  TOOLBAR.forEach((t, i) => {
    const r = toolRect(i);
    const active = state.tool === t.id;
    ctx.fillStyle = active ? '#ffd93b' : 'rgba(255,255,255,0.12)';
    rr(r.x, r.y, r.w, r.h, 10); ctx.fill();
    if (active) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; rr(r.x, r.y, r.w, r.h, 10); ctx.stroke(); }
    text(t.label, r.x + r.w / 2, r.y + 24, 15, active ? '#3a2c00' : '#fff', 'center', '700');
    if (CROP_KEYS.includes(t.id)) {
      text('seeds: ' + state.seeds[t.id], r.x + r.w / 2, r.y + 48, 13, active ? '#5a4600' : '#cfe8c9', 'center');
      text('buy ' + CROPS[t.id].seedCost + 'c [B]', r.x + r.w / 2, r.y + 65, 11, active ? '#5a4600' : '#9fc79a', 'center');
    } else {
      const hint = t.id === 'water' ? 'grow tonight' : (t.id === 'harvest' ? 'ripe only' : 'empty a bed');
      text(hint, r.x + r.w / 2, r.y + 52, 12, active ? '#5a4600' : '#cfe8c9', 'center');
    }
    text(String(i + 1), r.x + 12, r.y + 14, 12, active ? '#3a2c00' : '#9fc79a', 'center', '800');
  });
}

function drawSidePanel() {
  const x = 996, y = 92, w = 268, h = 596;
  ctx.fillStyle = 'rgba(24,44,22,0.9)'; rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; rr(x, y, w, h, 14); ctx.stroke();
  text('🧺 Harvest basket', x + 16, y + 26, 18, '#fff', 'left', '800');
  const pm = priceMult(state.day);
  text(pm > 1 ? 'market +' + Math.round((pm - 1) * 100) + '% today!' : (pm < 1 ? 'market slow today' : 'market steady'), x + 16, y + 48, 13, pm > 1 ? '#ffd93b' : '#9fc79a', 'left', '700');
  let yy = y + 76;
  for (const k of CROP_KEYS) {
    text(CROPS[k].emoji + ' ' + CROPS[k].name, x + 16, yy, 15, '#eaffea', 'left');
    text('× ' + state.basket[k] + '  (' + CROPS[k].sell + 'c)', x + w - 16, yy, 15, '#ffe066', 'right');
    yy += 26;
  }
  // sell button
  const sb = { x: x + 16, y: yy + 4, w: w - 32, h: 40 };
  ctx.fillStyle = basketValue() > 0 ? '#ffd93b' : 'rgba(255,255,255,0.15)';
  rr(sb.x, sb.y, sb.w, sb.h, 10); ctx.fill();
  text('Sell basket · ' + basketValue() + 'c', sb.x + sb.w / 2, sb.y + 20, 16, basketValue() > 0 ? '#3a2c00' : '#9fc79a', 'center', '800');
  state._sellBtn = sb;
  yy = sb.y + 62;
  text('🌱 Seed shop', x + 16, yy, 18, '#fff', 'left', '800'); yy += 30;
  state._buyBtns = [];
  for (const k of CROP_KEYS) {
    const b = { x: x + 16, y: yy - 13, w: w - 32, h: 26, key: k };
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; rr(b.x, b.y, b.w, b.h, 7); ctx.fill();
    text(CROPS[k].emoji + ' ' + CROPS[k].name + ' seed', b.x + 10, yy, 14, '#eaffea', 'left');
    text(CROPS[k].seedCost + 'c · ' + CROPS[k].days + 'd', b.x + b.w - 10, yy, 13, '#ffe066', 'right');
    state._buyBtns.push(b);
    yy += 32;
  }
  yy += 8;
  text('🎯 Season goals', x + 16, yy, 18, '#fff', 'left', '800'); yy += 28;
  const goals = seasonGoals();
  for (const g of goals) {
    text((g.done ? '✅ ' : '⬜ ') + g.label, x + 16, yy, 14, g.done ? '#a7e8a0' : '#eaffea', 'left');
    yy += 24;
  }
  yy += 6;
  // calendar + sleep buttons
  const cb = { x: x + 16, y: yy, w: (w - 40) / 2, h: 42 };
  ctx.fillStyle = '#7cc7ff'; rr(cb.x, cb.y, cb.w, cb.h, 10); ctx.fill();
  text('📅 Calendar', cb.x + cb.w / 2, cb.y + 21, 15, '#0b2c44', 'center', '800');
  state._calBtn = cb;
  const nb = { x: cb.x + cb.w + 8, y: yy, w: (w - 40) / 2, h: 42 };
  ctx.fillStyle = '#ffd93b'; rr(nb.x, nb.y, nb.w, nb.h, 10); ctx.fill();
  text('🌙 Sleep', nb.x + nb.w / 2, nb.y + 21, 15, '#3a2c00', 'center', '800');
  state._sleepBtn = nb;
  text('Keys: 1–8 tools · B buy ·', x + 16, yy + 62, 12, '#9fc79a', 'left');
  text('Space sleep · C calendar · M mute', x + 16, yy + 80, 12, '#9fc79a', 'left');
}

function seasonGoals() {
  const ripe = state.beds.filter((b) => b && stageOf(b) === 3).length;
  return [
    { label: 'Harvest 10 crops (' + state.harvested + '/10)', done: state.harvested >= 10 },
    { label: 'Earn 200c selling (' + state.sold + '/200)', done: state.sold >= 200 },
    { label: 'Grow a pumpkin', done: state.basket.pumpkin > 0 || state.harvested > 0 && state._grewPumpkin },
    { label: 'Reach day 20', done: state.day >= 20 },
  ];
}

// ---------- screens ----------
function drawTitle() {
  drawSky(); drawBeds(); drawGardener();
  ctx.fillStyle = 'rgba(16,34,14,0.72)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,252,240,0.97)'; rr(290, 150, 700, 470, 22); ctx.fill();
  ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = 5; rr(290, 150, 700, 470, 22); ctx.stroke();
  text('🌻 Verdant Vale', 640, 225, 52, '#2e6b2e', 'center', '900');
  text('a season in the garden', 640, 268, 22, '#7a4a21', 'center', '600');
  const lines = [
    'One spring season, 28 days. Plant seeds in the beds,',
    'water them every day (rain helps!), harvest when ripe,',
    'and sell your produce at the stall. Buy more seeds,',
    'grow pumpkins and sunflowers, and finish the season goals.',
    '',
    'Mouse: pick a tool, click a bed.  Keys 1–8 pick tools,',
    'B buys a seed, Space sleeps to the next day, C opens',
    'the season calendar. Dry crops wilt — keep them watered!',
  ];
  lines.forEach((l, i) => text(l, 640, 322 + i * 30, 19, '#3c4a3a', 'center', '500'));
  ctx.fillStyle = '#ffd93b'; rr(490, 530, 300, 58, 14); ctx.fill();
  ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 3; rr(490, 530, 300, 58, 14); ctx.stroke();
  text('▶  Start the season', 640, 559, 24, '#3a2c00', 'center', '900');
  state._startBtn = { x: 490, y: 530, w: 300, h: 58 };
}

function drawCalendar() {
  ctx.fillStyle = 'rgba(16,34,14,0.78)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fffdf2'; rr(240, 90, 800, 620, 20); ctx.fill();
  ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = 5; rr(240, 90, 800, 620, 20); ctx.stroke();
  text('📅 Spring calendar — 28 days', 640, 140, 32, '#2e6b2e', 'center', '900');
  text('Rain waters every bed. Plan long crops early: pumpkins need 6 watered days.', 640, 176, 16, '#7a4a21', 'center');
  const gx = 300, gy = 210, cw = 98, ch = 82;
  for (let d = 1; d <= SEASON_DAYS; d++) {
    const c = (d - 1) % 7, r = Math.floor((d - 1) / 7);
    const x = gx + c * (cw + 6), y = gy + r * (ch + 6);
    const today = d === state.day, past = d < state.day;
    ctx.fillStyle = today ? '#ffd93b' : (past ? '#e6e2d0' : '#f4fbef');
    rr(x, y, cw, ch, 10); ctx.fill();
    ctx.strokeStyle = today ? '#b8860b' : '#c9c2a8'; ctx.lineWidth = today ? 3 : 1.5; rr(x, y, cw, ch, 10); ctx.stroke();
    text(String(d), x + 12, y + 16, 16, '#3c4a3a', 'left', '800');
    const w = WEATHER[d - 1];
    text(w === 'rain' ? '🌧' : (w === 'sun' ? '☀️' : '⛅'), x + cw / 2, y + 42, 26, '#333', 'center');
    text(w === 'rain' ? 'rain' : (w === 'sun' ? 'sunny' : 'cloudy'), x + cw / 2, y + 66, 12, '#7a7a6a', 'center');
    if (today) text('TODAY', x + cw - 8, y + 16, 11, '#b8860b', 'right', '900');
  }
  text('Click anywhere or press C to return to the garden.', 640, 682, 15, '#7a4a21', 'center');
}

function drawEnd() {
  drawSky(); drawBeds(); drawGardener();
  ctx.fillStyle = 'rgba(16,34,14,0.78)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fffdf2'; rr(320, 170, 640, 430, 22); ctx.fill();
  ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = 5; rr(320, 170, 640, 430, 22); ctx.stroke();
  text('🌅 Season complete!', 640, 240, 40, '#2e6b2e', 'center', '900');
  const goals = seasonGoals();
  const doneCount = goals.filter((g) => g.done).length;
  const score = state.coins + basketValue() + doneCount * 50;
  const lines = [
    'Coins in pocket: ' + state.coins + 'c',
    'Crops harvested: ' + state.harvested,
    'Earned from sales: ' + state.sold + 'c',
    'Goals finished: ' + doneCount + ' / ' + goals.length,
    '',
    'Season score: ' + score,
    score >= 400 ? 'A legendary harvest! 🏆' : (score >= 250 ? 'A fine season in the vale. 🌻' : 'The vale thanks you for tending it. 🌱'),
  ];
  lines.forEach((l, i) => text(l, 640, 305 + i * 34, 21, '#3c4a3a', 'center', i === 5 ? '900' : '600'));
  ctx.fillStyle = '#ffd93b'; rr(490, 520, 300, 54, 14); ctx.fill();
  ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 3; rr(490, 520, 300, 54, 14); ctx.stroke();
  text('↻  Play again', 640, 547, 23, '#3a2c00', 'center', '900');
  state._againBtn = { x: 490, y: 520, w: 300, h: 54 };
}

function drawParticles(dt) {
  for (const p of state.particles) {
    p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.kind === 'spark') p.vy += 40 * dt;
    const a = Math.max(0, 1 - p.life / p.max);
    ctx.globalAlpha = a; ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  state.particles = state.particles.filter((p) => p.life < p.max);
  for (const f of state.floaters) {
    f.life += dt; f.y -= 34 * dt;
    ctx.globalAlpha = Math.max(0, 1 - f.life / 1.4);
    text(f.text, f.x, f.y, 20, f.color, 'center', '900');
  }
  ctx.globalAlpha = 1;
  state.floaters = state.floaters.filter((f) => f.life < 1.4);
  // butterflies
  for (const b of state.butterflies) {
    b.p += dt * 2;
    const x = b.x + Math.sin(b.p * 0.7) * 60, y = b.y + Math.sin(b.p * 1.7) * 18;
    const flap = Math.abs(Math.sin(b.p * 6)) * 7 + 2;
    ctx.fillStyle = '#c77dff';
    ctx.beginPath(); ctx.ellipse(x - flap, y, 7, 4.5, -0.5, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + flap, y, 7, 4.5, 0.5, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(x, y, 2, 0, 6.29); ctx.fill();
  }
}

// ---------- main loop ----------
let lastTs = 0;
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
  lastTs = ts;
  state.time += dt;
  if (state.messageT > 0) state.messageT -= dt;
  if (state.watering > 0) state.watering -= dt;
  state.gardenerX += (state.gardenerTargetX - state.gardenerX) * Math.min(1, dt * 5);

  if (state.screen === 'title') {
    drawTitle();
  } else if (state.screen === 'calendar') {
    drawSky(); drawBeds(); drawTopBar(); drawCalendar();
  } else if (state.screen === 'end') {
    drawEnd();
  } else {
    drawSky();
    drawBeds();
    drawGardener();
    drawTopBar();
    drawSidePanel();
    drawToolbar();
    if (state.messageT > 0 && state.message) {
      ctx.fillStyle = 'rgba(24,44,22,0.92)';
      const wdt = Math.max(320, state.message.length * 9.4);
      rr(640 - wdt / 2, 92, wdt, 38, 12); ctx.fill();
      text(state.message, 640, 111, 17, '#fff', 'center', '700');
    }
  }
  drawParticles(dt);
  if (shotParam === 'water' && Math.random() < 0.5) {
    const r = bedRect(6);
    addParticles(r.x + r.w / 2, r.y + r.h / 2 - 26, 3, '#4dabf7', 'drop');
    state.watering = 0.7;
  }
  requestAnimationFrame(frame);
}

// ---------- input ----------
function inRect(x, y, r) { return r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
function canvasPos(ev) {
  const rect = cv.getBoundingClientRect();
  return { x: (ev.clientX - rect.left) * (W / rect.width), y: (ev.clientY - rect.top) * (H / rect.height) };
}
cv.addEventListener('mousemove', (ev) => {
  const p = canvasPos(ev);
  state.hoverBed = -1;
  if (state.screen === 'play') {
    for (let i = 0; i < state.beds.length; i++) if (inRect(p.x, p.y, bedRect(i))) state.hoverBed = i;
  }
});
cv.addEventListener('click', (ev) => {
  const p = canvasPos(ev);
  if (state.screen === 'title') {
    if (inRect(p.x, p.y, state._startBtn)) { state.screen = 'play'; say('Pick a seed packet, then click a bed to plant.'); sfx.day(); }
    return;
  }
  if (state.screen === 'calendar') { state.screen = 'play'; return; }
  if (state.screen === 'end') {
    if (inRect(p.x, p.y, state._againBtn)) location.reload();
    return;
  }
  // play
  for (let i = 0; i < TOOLBAR.length; i++) {
    if (inRect(p.x, p.y, toolRect(i))) { state.tool = TOOLBAR[i].id; return; }
  }
  if (inRect(p.x, p.y, state._sellBtn)) { sellBasket(); return; }
  if (inRect(p.x, p.y, state._sleepBtn)) { nextDay(); return; }
  if (inRect(p.x, p.y, state._calBtn)) { state.screen = 'calendar'; return; }
  for (const b of (state._buyBtns || [])) if (inRect(p.x, p.y, b)) { buySeed(b.key); return; }
  for (let i = 0; i < state.beds.length; i++) {
    if (inRect(p.x, p.y, bedRect(i))) { useToolOnBed(i); return; }
  }
});
window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if (state.screen === 'title' && (k === ' ' || k === 'enter')) { state.screen = 'play'; return; }
  if (k === 'c') { state.screen = state.screen === 'calendar' ? 'play' : 'calendar'; return; }
  if (state.screen !== 'play') return;
  const n = parseInt(k, 10);
  if (n >= 1 && n <= TOOLBAR.length) state.tool = TOOLBAR[n - 1].id;
  else if (k === ' ') { ev.preventDefault(); nextDay(); }
  else if (k === 'b' && CROP_KEYS.includes(state.tool)) buySeed(state.tool);
  else if (k === 'm') { state.muted = !state.muted; say(state.muted ? 'Sound off.' : 'Sound on.'); }
});

// track pumpkin goal
const _origHarvest = useToolOnBed;

// ---------- deterministic screenshot scenes ----------
function stageShot(name) {
  state.screen = 'play';
  const plant = (i, crop, age, watered) => { state.beds[i] = { crop, age, watered: !!watered, dryDays: 0 }; };
  if (name === 'cover') {
    state.day = 14; state.coins = 186; state.tool = 'water';
    state.seeds = { carrot: 4, tomato: 2, berry: 3, sunflower: 1, pumpkin: 2 };
    state.basket = { carrot: 3, tomato: 2, berry: 1, sunflower: 0, pumpkin: 0 };
    state.harvested = 9; state.sold = 142;
    plant(0, 'pumpkin', 6, true); plant(1, 'tomato', 4, true); plant(2, 'carrot', 2, true);
    plant(3, 'sunflower', 5, true); plant(4, 'berry', 3, true);
    plant(5, 'carrot', 3, true); plant(6, 'berry', 4, true); plant(7, 'tomato', 2, false);
    plant(8, 'sunflower', 3, true); plant(9, 'pumpkin', 4, true);
    plant(10, 'tomato', 4, true); plant(11, 'carrot', 1, true); plant(12, 'berry', 2, true);
    plant(13, 'pumpkin', 6, true); plant(15, 'sunflower', 5, true); plant(16, 'carrot', 3, true);
    plant(17, 'tomato', 3, true); plant(18, 'berry', 4, true);
    say('Day 14 — the vale is glowing. Harvest the ripe beds!');
  } else if (name === 'water') {
    state.day = 6; state.coins = 64; state.tool = 'water';
    state.seeds = { carrot: 3, tomato: 2, berry: 1, sunflower: 2, pumpkin: 1 };
    plant(0, 'carrot', 1, true); plant(1, 'tomato', 2, true); plant(2, 'berry', 1, false);
    plant(5, 'sunflower', 2, true); plant(6, 'carrot', 2, true); plant(7, 'pumpkin', 1, true);
    plant(10, 'tomato', 1, true); plant(11, 'berry', 2, true);
    state.gardenerX = 470; state.gardenerTargetX = 470; state.watering = 0.7;
    const r = bedRect(6);
    addParticles(r.x + r.w / 2, r.y + r.h / 2 - 26, 26, '#4dabf7', 'drop');
    say('Watered. It will grow tonight.');
  } else if (name === 'harvest') {
    state.day = 11; state.coins = 121; state.tool = 'harvest';
    state.basket = { carrot: 4, tomato: 3, berry: 2, sunflower: 1, pumpkin: 1 };
    state.harvested = 12; state.sold = 96;
    plant(0, 'pumpkin', 6, true); plant(1, 'carrot', 3, true); plant(2, 'tomato', 4, true);
    plant(3, 'berry', 4, true); plant(4, 'sunflower', 5, true);
    plant(5, 'tomato', 4, true); plant(6, 'carrot', 2, true); plant(7, 'pumpkin', 3, true);
    plant(10, 'berry', 4, true); plant(11, 'sunflower', 2, true); plant(12, 'carrot', 3, true);
    addFloater(430, 300, '+1 🎃', '#fff3b0');
    say('Harvested! Sell it at the stall for coins.');
  } else if (name === 'calendar') {
    state.day = 14; state.coins = 186;
    plant(0, 'pumpkin', 6, true); plant(1, 'tomato', 4, true); plant(2, 'carrot', 2, true);
    state.screen = 'calendar';
  }
  state.messageT = 99;
}
const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) stageShot(shotParam);

requestAnimationFrame(frame);
