// Lantern Tide — Night Fishing at Glasswater Bay.
// An original, complete, offline fishing game: cast, wait for the bite,
// fight the fish on a tension line, log every species, sell the day's
// catch at the dock shop and upgrade your tackle before the lantern dies.
'use strict';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';
let seed = (parseInt(params.get('seed') || '20261214', 10) >>> 0) || 1;
function rng() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; }
function rr(a, b) { return a + rng() * (b - a); }
function ri(a, b) { return Math.floor(rr(a, b + 1)); }
function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }

// ---------------------------------------------------------------- species
// name, rarity tier, weight kg range, base value, body colour, fin colour,
// depth preference (0 surface .. 1 deep), fight strength, blurb
const SPECIES = [
  ['Silver Dace',      0, [0.1, 0.6],   4,  '#c9d6dd', '#8fa8b5', 0.15, 0.25, 'A quick flash under the lantern light.'],
  ['Moon Perch',       0, [0.3, 1.4],   8,  '#d8c690', '#a98f4e', 0.30, 0.35, 'Striped like the pier shadows at dusk.'],
  ['Glasswater Trout', 1, [0.6, 2.8],   16, '#9fc6b8', '#4e7d6b', 0.45, 0.50, 'Speckled with bay-glass green.'],
  ['Ember Koi',        1, [0.8, 3.5],   22, '#e08a4c', '#a34d1e', 0.35, 0.45, 'It glows faintly when the water is still.'],
  ['Velvet Catfish',   1, [1.2, 5.0],   26, '#6b6f8e', '#3d405c', 0.85, 0.60, 'Whiskers first, questions later.'],
  ['Tide Runner',      2, [1.0, 4.2],   38, '#5fa8c9', '#2c5f7d', 0.25, 0.75, 'Built for the race back to open water.'],
  ['Lantern Eel',      2, [0.9, 3.8],   44, '#8fd0c2', '#2e6b5c', 0.70, 0.70, 'Its tail-tip burns like a harbour lamp.'],
  ['Copper Sturgeon',  2, [3.0, 11.0],  65, '#b07a4a', '#6e4520', 0.90, 0.85, 'Armoured, ancient, unimpressed.'],
  ['Starfall Ray',     3, [2.5, 9.0],   95, '#7d86c9', '#434a86', 0.60, 0.80, 'A fallen constellation, still swimming.'],
  ['Aurora Salmon',    3, [2.0, 7.5],   110,'#a8d8a0', '#c96f8a', 0.40, 0.90, 'Scales shift green to rose as it turns.'],
  ['Old Bell Carp',    3, [4.0, 14.0],  130,'#c9a44c', '#7d5f1e', 0.80, 0.95, 'Named for the chapel bell it once circled.'],
  ['Glass Leviathan',  4, [8.0, 26.0],  260,'#bfe3ea', '#5f93a8', 0.95, 1.25, 'The bay keeps one. Tonight it kept you.'],
];
const RARITY = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
const RARITY_COL = ['#b8c4c9', '#8fd0a0', '#6fb7e8', '#c99ae8', '#ffd98a'];
const LURES = [
  ['Bread Crumb', 0, 'Honest bait for honest fish.'],
  ['Glow Moth', 60, 'Bites come sooner after dark.'],
  ['Copper Spoon', 160, 'Rare fish notice the flash.'],
  ['Moon Pearl', 380, 'The deep ones rise for it.'],
];
const RODS = [
  ['Bamboo Rod', 0, 'Bends, creaks, holds.'],
  ['Cedar Rod', 90, 'Longer casts, calmer line.'],
  ['Carbon Rod', 240, 'Feather-light, iron-strong.'],
  ['Lantern Rod', 520, 'Its tip lights the strike zone.'],
];
const LINES = [
  ['Hemp Line', 0, 'Snaps if you bully it.'],
  ['Silk Line', 70, 'Forgives a heavy hand.'],
  ['Braided Line', 200, 'Nearly unbreakable.'],
];

// ------------------------------------------------------------------- state
const S = {
  mode: 'title',           // title | idle | charging | flying | waiting | bite | fighting | caught | log | shop | dayend
  t: 0, day: 1, clock: 0,  // clock 0..1 across the evening
  coins: 25, casts: 0, caught: 0, escaped: 0,
  log: {},                 // species index -> {count, best}
  basket: [],              // today's unsold fish {sp, kg, value}
  rod: 0, lure: 0, line: 0,
  power: 0, powerDir: 1,
  bobber: null,            // {x,y,vx,vy,landed}
  biteAt: 0, biteWindow: 0, nibbleAt: 0,
  fish: null,              // hooked fish {sp,kg,value,dist,tension,stamina,run}
  reeling: false, message: '', messageAt: 0,
  lastCatch: null, shopSel: 0, logSel: 0,
  particles: [], ripples: [], stars: [], shadows: [],
  muted: false, quest: 0,
};
const QUESTS = [
  ['Catch 3 fish', s => s.caught >= 3, 30],
  ['Log 4 species', s => Object.keys(s.log).length >= 4, 60],
  ['Land a Rare or better', s => Object.keys(s.log).some(i => SPECIES[i][1] >= 2), 90],
  ['Earn 300 coins in a day', s => s.dayEarned >= 300, 140],
  ['Log 8 species', s => Object.keys(s.log).length >= 8, 220],
];
S.dayEarned = 0; S.questDone = new Set();
for (let i = 0; i < 130; i++) S.stars.push({ x: rng() * W, y: rng() * 300, r: rr(0.6, 1.9), tw: rr(0, 6.28) });
for (let i = 0; i < 9; i++) S.shadows.push(newShadow(true));
function newShadow(anywhere) {
  return { x: anywhere ? rr(430, 1240) : (rng() < 0.5 ? 420 : 1260), y: rr(478, 672),
           v: rr(14, 42) * (rng() < 0.5 ? -1 : 1), s: rr(0.5, 1.5), ph: rr(0, 6.28) };
}
function say(msg) { S.message = msg; S.messageAt = S.t; }

// ------------------------------------------------------------------- audio
let AC = null;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } } return AC; }
function tone(freq, dur, type, gain, slide) {
  if (S.muted) return; const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), ac.currentTime + dur);
  g.gain.setValueAtTime(gain || 0.08, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
  o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + dur);
}
function splash(big) { tone(big ? 220 : 340, 0.28, 'sine', 0.10, 70); tone(90, 0.2, 'triangle', 0.06, 45); }
function chime(rare) { [523, 659, 784, 1047].slice(0, rare ? 4 : 3).forEach((f, i) => setTimeout(() => tone(f, 0.35, 'sine', 0.07), i * 90)); }

// --------------------------------------------------------------- mechanics
const PIER_X = 330, WATER_Y = 452;
function castRange() { return 380 + S.rod * 90; }
function startCharge() {
  if (S.mode !== 'idle') return;
  S.mode = 'charging'; S.power = 0; S.powerDir = 1;
}
function releaseCast() {
  if (S.mode !== 'charging') return;
  const p = S.power;
  S.casts++;
  S.bobber = { x: PIER_X + 66, y: 300, vx: 190 + p * castRange() * 0.92, vy: -(150 + p * 190), landed: false };
  S.mode = 'flying';
  tone(600, 0.18, 'sine', 0.05, 1100);
}
function landBobber() {
  const b = S.bobber; b.landed = true; b.y = WATER_Y + 14 + clamp((b.x - 430) / 820, 0, 1) * 120;
  splash(false); ripple(b.x, b.y, 26);
  S.mode = 'waiting';
  const lureBonus = [1, 0.72, 0.85, 0.6][S.lure];
  S.biteAt = S.t + rr(2.2, 6.5) * lureBonus;
  S.nibbleAt = S.t + rr(0.8, 1.8);
  say('The bobber settles. Watch it…');
}
function ripple(x, y, r) { S.ripples.push({ x, y, r: 4, max: r, a: 0.55 }); }
function burst(x, y, n, col) {
  for (let i = 0; i < n; i++) S.particles.push({ x, y, vx: rr(-90, 90), vy: rr(-190, -30), g: 420, life: rr(0.4, 0.9), col });
}
function rollSpecies(depth01) {
  const luck = [0, 0.4, 1.1, 2.0][S.lure] + S.clock * 0.7;
  let best = null, bestScore = -1;
  SPECIES.forEach((sp, i) => {
    const depthFit = 1 - Math.abs(sp[6] - depth01) * 0.85;
    const rarityW = [46, 30, 15, 6.5, 1.6][sp[1]] * (1 + luck * sp[1] * 0.45);
    const score = rng() * rarityW * Math.max(0.12, depthFit);
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return best;
}
function hookFish() {
  const depth01 = clamp((S.bobber.y - WATER_Y) / 190, 0, 1);
  const i = rollSpecies(depth01), sp = SPECIES[i];
  const kg = +(rr(sp[2][0], sp[2][1]) * (0.85 + rng() * 0.5)).toFixed(2);
  const value = Math.round(sp[3] * (0.6 + kg / sp[2][1]) * rr(0.9, 1.25));
  S.fish = { sp: i, kg, value, dist: clamp((S.bobber.x - PIER_X) / 8.4, 18, 96),
             tension: 0.35, stamina: 1, run: 0, x: S.bobber.x, y: S.bobber.y + 26 };
  S.mode = 'fighting';
  splash(true); burst(S.bobber.x, WATER_Y + 10, 22, '#cfe8f2');
  say('Hooked! Hold to reel — ease off when the line screams red.');
}
function landFish() {
  const f = S.fish, sp = SPECIES[f.sp];
  S.caught++; S.basket.push({ sp: f.sp, kg: f.kg, value: f.value });
  const e = S.log[f.sp] || (S.log[f.sp] = { count: 0, best: 0 });
  e.count++; e.best = Math.max(e.best, f.kg);
  S.lastCatch = { ...f, at: S.t, isNew: e.count === 1 };
  S.fish = null; S.bobber = null; S.mode = 'caught';
  chime(sp[1] >= 2); burst(430, 330, 30, RARITY_COL[sp[1]]);
  checkQuests();
}
function loseFish(why) {
  S.escaped++; S.fish = null; S.bobber = null; S.mode = 'idle';
  tone(300, 0.4, 'sine', 0.08, 90);
  say(why);
}
function checkQuests() {
  QUESTS.forEach((q, i) => {
    if (!S.questDone.has(i) && q[1](S)) {
      S.questDone.add(i); S.coins += q[2];
      say(`Quest complete: ${q[0]} (+${q[2]} coins)`);
    }
  });
}
function sellBasket() {
  const total = S.basket.reduce((a, f) => a + f.value, 0);
  if (total > 0) { S.coins += total; S.dayEarned += total; S.basket = []; chime(false); }
  checkQuests();
  return total;
}
function endDay() {
  const sold = sellBasket();
  S.mode = 'dayend'; S.daySold = sold;
}
function nextDay() {
  S.day++; S.clock = 0; S.dayEarned = 0; S.mode = 'idle'; S.bobber = null; S.fish = null;
  say(`Day ${S.day} at Glasswater Bay. The lantern is lit again.`);
}

function update(dt) {
  S.t += dt;
  if (['idle', 'charging', 'flying', 'waiting', 'bite', 'fighting', 'caught'].includes(S.mode)) {
    S.clock += dt / 300;                       // a five-minute evening
    if (S.clock >= 1 && S.mode !== 'fighting') { endDay(); return; }
    S.clock = Math.min(S.clock, 1);
  }
  S.shadows.forEach(sh => {
    sh.x += sh.v * dt; sh.ph += dt * 3;
    if (sh.x < 400 || sh.x > 1280) Object.assign(sh, newShadow(false));
  });
  S.ripples = S.ripples.filter(r => (r.r += dt * 46, r.a -= dt * 0.5, r.a > 0 && r.r < r.max + 30));
  S.particles = S.particles.filter(p => (p.x += p.vx * dt, p.y += p.vy * dt, p.vy += p.g * dt, (p.life -= dt) > 0));

  if (S.mode === 'charging') {
    S.power += S.powerDir * dt * 0.85;
    if (S.power >= 1) { S.power = 1; S.powerDir = -1; }
    if (S.power <= 0) { S.power = 0; S.powerDir = 1; }
  } else if (S.mode === 'flying' && S.bobber) {
    const b = S.bobber;
    b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 520 * dt;
    if (b.vy > 0 && b.y >= WATER_Y + 10) landBobber();
    if (b.x > 1252) { b.x = 1252; landBobber(); }
  } else if (S.mode === 'waiting') {
    if (S.t >= S.nibbleAt && S.t < S.biteAt) {
      ripple(S.bobber.x, S.bobber.y, 16); tone(880, 0.07, 'sine', 0.03);
      S.nibbleAt = S.t + rr(0.7, 1.6);
    }
    if (S.t >= S.biteAt) {
      S.mode = 'bite'; S.biteWindow = S.t + 0.85;
      splash(false); ripple(S.bobber.x, S.bobber.y, 34);
      tone(1240, 0.12, 'square', 0.05);
    }
  } else if (S.mode === 'bite') {
    if (S.t > S.biteWindow) { S.bobber = null; S.mode = 'idle'; say('Too slow — it spat the hook and left.'); }
  } else if (S.mode === 'fighting' && S.fish) {
    const f = S.fish, sp = SPECIES[f.sp];
    f.run -= dt;
    if (f.run <= -rr(1.2, 2.6)) f.run = rr(0.7, 1.5) * (0.6 + sp[7] * 0.6);
    const running = f.run > 0;
    const lineForgive = [1, 1.35, 1.8][S.line], rodCalm = [1, 0.85, 0.7, 0.55][S.rod];
    if (S.reeling) {
      f.dist -= dt * (running ? 2.5 : 13) * (1 + S.rod * 0.16);
      f.tension += dt * (running ? 0.62 : 0.30) * sp[7] * rodCalm / lineForgive;
      f.stamina -= dt * (running ? 0.05 : 0.16);
    } else {
      f.dist += dt * (running ? 9.5 * sp[7] : 1.6);
      f.tension -= dt * 0.55;
      f.stamina -= dt * 0.012;
    }
    f.tension = clamp(f.tension, 0, 1.15);
    f.x = PIER_X + 70 + f.dist * 8.4;
    f.y = WATER_Y + 34 + Math.sin(S.t * 5 + f.dist) * 12 + f.dist * 0.55;
    if (rng() < dt * 6) ripple(f.x, WATER_Y + 16, 22);
    if (f.tension >= 1.12) loseFish('SNAP! The line gave way. A stronger line would forgive that.');
    else if (f.dist > 104) loseFish('It ran for the deep channel and shook free.');
    else if (f.dist <= 4 || f.stamina <= 0) landFish();
  }
}

// ----------------------------------------------------------------- drawing
function rr2(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function panel(x, y, w, h, alpha) {
  ctx.fillStyle = `rgba(8,24,38,${alpha == null ? 0.86 : alpha})`;
  rr2(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,138,0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(str, x, y, size, col, align, bold) {
  ctx.font = `${bold ? '700 ' : ''}${size}px Georgia, serif`;
  ctx.fillStyle = col || '#f3e9d2'; ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}
function drawFishShape(x, y, len, body, fin, flip, alpha) {
  ctx.save(); ctx.translate(x, y); ctx.scale(flip ? -1 : 1, 1);
  ctx.globalAlpha = alpha == null ? 1 : alpha;
  const h = len * 0.34, wag = Math.sin(S.t * 7 + x * 0.05) * len * 0.05;
  ctx.fillStyle = fin;
  ctx.beginPath(); ctx.moveTo(-len * 0.42, 0);
  ctx.lineTo(-len * 0.68, -h * 0.85 + wag); ctx.lineTo(-len * 0.62, 0); ctx.lineTo(-len * 0.68, h * 0.85 + wag);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.ellipse(0, 0, len * 0.5, h * 0.62, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = fin;
  ctx.beginPath(); ctx.moveTo(-len * 0.08, -h * 0.5); ctx.lineTo(len * 0.14, -h * 0.92); ctx.lineTo(len * 0.3, -h * 0.42); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.ellipse(len * 0.05, h * 0.28, len * 0.16, h * 0.3, 0.6, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(10,30,45,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(len * 0.22, 0, h * 0.52, -1.1, 1.1); ctx.stroke();
  ctx.fillStyle = '#10222f';
  ctx.beginPath(); ctx.arc(len * 0.34, -h * 0.16, Math.max(2, len * 0.035), 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.arc(len * 0.35, -h * 0.2, Math.max(1, len * 0.014), 0, 6.29); ctx.fill();
  ctx.restore();
}
function drawScene() {
  const dusk = S.clock;
  const sky = ctx.createLinearGradient(0, 0, 0, WATER_Y);
  sky.addColorStop(0, dusk < 0.5 ? '#1d3a5f' : '#0c1c38');
  sky.addColorStop(0.55, dusk < 0.5 ? '#7d5a7a' : '#3a3560');
  sky.addColorStop(1, dusk < 0.5 ? '#e8956d' : '#8a5a68');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, WATER_Y);
  S.stars.forEach(s => {
    ctx.globalAlpha = (0.25 + dusk * 0.75) * (0.6 + 0.4 * Math.sin(S.t * 2 + s.tw));
    ctx.fillStyle = '#fff6dd'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.29); ctx.fill();
  });
  ctx.globalAlpha = 1;
  // moon + halo
  const mx = 936, my = 96;
  const halo = ctx.createRadialGradient(mx, my, 10, mx, my, 130);
  halo.addColorStop(0, 'rgba(255,240,200,0.5)'); halo.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = halo; ctx.fillRect(mx - 140, my - 140, 280, 280);
  ctx.fillStyle = '#f7ecd0'; ctx.beginPath(); ctx.arc(mx, my, 40, 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(210,190,150,0.5)';
  [[-12, -8, 9], [14, 10, 7], [4, -20, 5]].forEach(c => { ctx.beginPath(); ctx.arc(mx + c[0], my + c[1], c[2], 0, 6.29); ctx.fill(); });
  // far hills + lighthouse
  ctx.fillStyle = '#24344f';
  ctx.beginPath(); ctx.moveTo(0, WATER_Y);
  [[0, 392], [180, 330], [360, 386], [560, 318], [760, 382], [950, 336], [1130, 388], [1280, 352], [1280, WATER_Y]]
    .forEach(p => ctx.lineTo(p[0], p[1]));
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#16263e';
  ctx.beginPath(); ctx.moveTo(0, WATER_Y);
  [[0, 428], [260, 392], [520, 430], [820, 396], [1080, 432], [1280, 408], [1280, WATER_Y]]
    .forEach(p => ctx.lineTo(p[0], p[1]));
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8dcc0'; ctx.fillRect(1176, 300, 22, 138);
  ctx.fillStyle = '#b04a3a'; ctx.fillRect(1176, 322, 22, 16); ctx.fillRect(1176, 356, 22, 16);
  ctx.fillStyle = '#2c2c34'; ctx.beginPath(); ctx.moveTo(1170, 302); ctx.lineTo(1187, 278); ctx.lineTo(1204, 302); ctx.closePath(); ctx.fill();
  const beam = 0.5 + 0.5 * Math.sin(S.t * 0.7);
  const bg = ctx.createLinearGradient(1187, 292, 760, 420);
  bg.addColorStop(0, `rgba(255,232,170,${0.20 + beam * 0.16})`); bg.addColorStop(1, 'rgba(255,232,170,0)');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.moveTo(1187, 292); ctx.lineTo(740, 386); ctx.lineTo(780, 452); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(1187, 294, 7, 0, 6.29); ctx.fill();
  // water
  const wat = ctx.createLinearGradient(0, WATER_Y, 0, H);
  wat.addColorStop(0, '#1d4a63'); wat.addColorStop(0.4, '#14384f'); wat.addColorStop(1, '#081c2c');
  ctx.fillStyle = wat; ctx.fillRect(0, WATER_Y, W, H - WATER_Y);
  ctx.fillStyle = 'rgba(255,190,130,0.20)'; ctx.fillRect(0, WATER_Y, W, 3);
  for (let i = 0; i < 46; i++) {
    const y = WATER_Y + 12 + i * 5.6, wob = Math.sin(S.t * 1.6 + i * 1.7) * 26;
    ctx.strokeStyle = `rgba(190,225,240,${0.05 + (i % 5) * 0.016})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(360 + ((i * 173) % 760) + wob, y);
    ctx.lineTo(430 + ((i * 173) % 760) + wob, y); ctx.stroke();
  }
  // moon glitter path
  for (let i = 0; i < 26; i++) {
    const y = WATER_Y + 10 + i * 10, spread = 16 + i * 5;
    ctx.strokeStyle = `rgba(255,240,200,${0.34 - i * 0.011})`; ctx.lineWidth = 3;
    const cx = mx + Math.sin(S.t * 2.2 + i * 2.1) * spread * 0.5;
    ctx.beginPath(); ctx.moveTo(cx - spread * 0.4, y); ctx.lineTo(cx + spread * 0.4, y); ctx.stroke();
  }
  // fish shadows under the surface
  S.shadows.forEach(sh => drawFishShape(sh.x, sh.y + Math.sin(sh.ph) * 4, 54 * sh.s, '#0d2c40', '#0d2c40', sh.v < 0, 0.55));
  S.ripples.forEach(r => {
    ctx.strokeStyle = `rgba(205,235,248,${r.a})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.3, 0, 0, 6.29); ctx.stroke();
  });
  drawPier();
  drawLine();
  S.particles.forEach(p => { ctx.fillStyle = p.col; ctx.globalAlpha = clamp(p.life, 0, 1); ctx.fillRect(p.x, p.y, 4, 4); });
  ctx.globalAlpha = 1;
}
function drawPier() {
  // posts + planks
  ctx.fillStyle = '#4a3421';
  [70, 180, 292].forEach(x => ctx.fillRect(x, 392, 20, 210));
  ctx.fillStyle = '#6b4a2c'; ctx.fillRect(18, 382, 356, 16);
  ctx.strokeStyle = 'rgba(30,18,8,0.55)'; ctx.lineWidth = 2;
  for (let x = 34; x < 370; x += 34) { ctx.beginPath(); ctx.moveTo(x, 382); ctx.lineTo(x, 398); ctx.stroke(); }
  ctx.fillStyle = '#593d24'; ctx.fillRect(18, 398, 356, 8);
  // crate, bucket, coiled rope
  ctx.fillStyle = '#7a5a34'; ctx.fillRect(52, 340, 46, 42);
  ctx.strokeStyle = '#4a3421'; ctx.strokeRect(52, 340, 46, 42);
  ctx.beginPath(); ctx.moveTo(52, 340); ctx.lineTo(98, 382); ctx.moveTo(98, 340); ctx.lineTo(52, 382); ctx.stroke();
  ctx.fillStyle = '#8a97a3'; ctx.beginPath(); ctx.moveTo(112, 352); ctx.lineTo(146, 352); ctx.lineTo(140, 382); ctx.lineTo(118, 382); ctx.closePath(); ctx.fill();
  if (S.basket.length) drawFishShape(129, 350, 44, SPECIES[S.basket[S.basket.length - 1].sp][4], SPECIES[S.basket[S.basket.length - 1].sp][5], false, 1);
  ctx.strokeStyle = '#c9b083'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(196, 378, 24, 7, 0, 0, 6.29); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(196, 374, 17, 5, 0, 0, 6.29); ctx.stroke();
  // lantern post + glow (the bay's namesake)
  ctx.fillStyle = '#3a2a18'; ctx.fillRect(246, 252, 8, 132);
  const flick = 0.85 + 0.15 * Math.sin(S.t * 11) * Math.sin(S.t * 5.3);
  const lg = ctx.createRadialGradient(250, 240, 4, 250, 240, 190);
  lg.addColorStop(0, `rgba(255,196,96,${0.55 * flick})`); lg.addColorStop(1, 'rgba(255,196,96,0)');
  ctx.fillStyle = lg; ctx.fillRect(50, 40, 400, 400);
  ctx.fillStyle = '#2c2c34'; rr2(232, 216, 36, 46, 6); ctx.fill();
  ctx.fillStyle = `rgba(255,214,120,${flick})`; rr2(238, 224, 24, 30, 4); ctx.fill();
  ctx.fillStyle = '#fff3cf'; ctx.beginPath(); ctx.ellipse(250, 242, 5, 9, 0, 0, 6.29); ctx.fill();
  // the fisher
  const fx = 300, fy = 382, lean = S.mode === 'charging' ? -S.power * 0.16 : S.mode === 'fighting' ? 0.14 : 0.03;
  ctx.save(); ctx.translate(fx, fy); ctx.rotate(lean);
  ctx.strokeStyle = '#22303e'; ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -52); ctx.lineTo(-8, 0); ctx.moveTo(0, -52); ctx.lineTo(16, -2); ctx.stroke();
  ctx.strokeStyle = '#31506b'; ctx.lineWidth = 17;
  ctx.beginPath(); ctx.moveTo(0, -52); ctx.lineTo(4, -104); ctx.stroke();
  ctx.fillStyle = '#e0b48c'; ctx.beginPath(); ctx.arc(7, -122, 15, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#b04a3a';
  ctx.beginPath(); ctx.ellipse(7, -132, 24, 7, -0.12, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(7, -134, 14, 3.14, 0); ctx.fill();
  ctx.strokeStyle = '#31506b'; ctx.lineWidth = 11;
  ctx.beginPath(); ctx.moveTo(4, -98); ctx.lineTo(38, -82); ctx.moveTo(4, -92); ctx.lineTo(30, -66); ctx.stroke();
  ctx.restore();
  // rod
  const bend = S.mode === 'charging' ? S.power * 46 : S.mode === 'fighting' ? 30 + S.fish.tension * 60 : 8;
  ctx.strokeStyle = ['#8a6a3c', '#a87c4c', '#3c4652', '#c9a44c'][S.rod]; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(fx + 30, fy - 72);
  ctx.quadraticCurveTo(fx + 96, fy - 128 - bend * 0.2, fx + 150, fy - 108 + bend);
  ctx.stroke();
  S.rodTip = { x: fx + 150, y: fy - 108 + bend };
}
function drawLine() {
  const tip = S.rodTip || { x: 450, y: 282 };
  let end = null;
  if (S.mode === 'fighting' && S.fish) end = { x: S.fish.x, y: S.fish.y - 8 };
  else if (S.bobber) end = { x: S.bobber.x, y: S.bobber.y };
  if (!end) return;
  ctx.strokeStyle = S.mode === 'fighting' && S.fish.tension > 0.8 ? 'rgba(255,110,90,0.95)' : 'rgba(240,248,255,0.8)';
  ctx.lineWidth = 1.8;
  const sag = S.mode === 'fighting' ? 6 : 42;
  ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
  ctx.quadraticCurveTo((tip.x + end.x) / 2, Math.max(tip.y, end.y) + sag, end.x, end.y);
  ctx.stroke();
  if (S.mode === 'fighting' && S.fish) {
    const sp = SPECIES[S.fish.sp];
    const len = 62 + S.fish.kg * 7;
    drawFishShape(S.fish.x, S.fish.y, len, sp[4], sp[5], true, 0.96);
    if (S.fish.run > 0) text('IT RUNS!', S.fish.x, S.fish.y - 46, 21, '#ffb09a', 'center', true);
  } else if (S.bobber) {
    const b = S.bobber, dip = S.mode === 'bite' ? 9 : Math.sin(S.t * 3.2) * 2.5;
    ctx.fillStyle = '#e8e2d2'; ctx.beginPath(); ctx.arc(b.x, b.y + dip, 8, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#c93a2e'; ctx.beginPath(); ctx.arc(b.x, b.y + dip, 8, 3.14, 6.29); ctx.fill();
    ctx.strokeStyle = '#2c2c34'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(b.x, b.y + dip - 8); ctx.lineTo(b.x, b.y + dip - 20); ctx.stroke();
    if (S.mode === 'bite') {
      ctx.fillStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(b.x + 26, b.y - 58, 21, 0, 6.29); ctx.fill();
      text('!', b.x + 26, b.y - 47, 32, '#7d2c14', 'center', true);
    }
  }
}

function bar(x, y, w, h, frac, col, label) {
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr2(x, y, w, h, h / 2); ctx.fill();
  ctx.fillStyle = col; if (frac > 0) { rr2(x, y, Math.max(h, w * clamp(frac, 0, 1)), h, h / 2); ctx.fill(); }
  if (label) text(label, x + w / 2, y + h - 4, 13, '#0d2233', 'center', true);
}
function drawHUD() {
  panel(18, 16, 512, 86);
  text('LANTERN TIDE', 38, 52, 30, '#ffd98a', 'left', true);
  text(`Day ${S.day} · Glasswater Bay`, 38, 80, 17, '#cdbf9f');
  const basketVal = S.basket.reduce((a, f) => a + f.value, 0);
  text(`Coins ${S.coins}`, 300, 52, 21, '#ffe9a8', 'left', true);
  text(`Caught ${S.caught} · Basket ${S.basket.length} (${basketVal}c)`, 300, 80, 16, '#d8e6ee');
  // lantern clock: the evening burns down
  panel(1018, 16, 244, 86);
  text('LANTERN', 1038, 44, 15, '#cdbf9f', 'left', true);
  bar(1038, 54, 204, 16, 1 - S.clock, S.clock > 0.8 ? '#e86a4c' : '#ffc460');
  text(S.clock > 0.8 ? 'Nearly out — sell soon!' : 'Evening light remains', 1038, 92, 14, '#d8e6ee');
  // tackle + quest strip
  panel(18, 632, 700, 70);
  text(`${RODS[S.rod][0]} · ${LURES[S.lure][0]} · ${LINES[S.line][0]}`, 38, 662, 17, '#ffe9a8', 'left', true);
  const nextQ = QUESTS.findIndex((q, i) => !S.questDone.has(i));
  text(nextQ >= 0 ? `Quest: ${QUESTS[nextQ][0]}  (+${QUESTS[nextQ][2]}c)` : 'All quests complete — legend of the bay!',
       38, 688, 16, '#d8e6ee');
  panel(932, 632, 330, 70);
  text('[L] Log   [B] Shop   [M] Mute', 952, 662, 16, '#d8e6ee');
  text(`Species ${Object.keys(S.log).length}/12 · Casts ${S.casts}`, 952, 688, 16, '#cdbf9f');
  if (S.message && S.t - S.messageAt < 4.5 && !['title', 'log', 'shop', 'dayend'].includes(S.mode)) {
    panel(390, 116, 500, 44, 0.78);
    text(S.message, 640, 145, 18, '#fff3cf', 'center');
  }
  if (S.mode === 'charging') {
    panel(490, 556, 300, 58);
    text('CAST POWER', 640, 580, 15, '#cdbf9f', 'center', true);
    bar(512, 588, 256, 16, S.power, S.power > 0.85 ? '#e86a4c' : '#7fd0a0');
  }
  if (S.mode === 'idle') {
    panel(470, 556, 340, 44, 0.78);
    text('Hold SPACE / mouse to cast', 640, 585, 19, '#fff3cf', 'center', true);
  }
  if (S.mode === 'fighting' && S.fish) {
    const f = S.fish;
    panel(286, 520, 480, 96);
    text(`LINE TENSION`, 310, 548, 15, '#cdbf9f', 'left', true);
    bar(310, 556, 432, 18, f.tension, f.tension > 0.8 ? '#e84c3a' : f.tension > 0.55 ? '#ffc460' : '#7fd0a0');
    text(`Distance ${Math.max(0, f.dist).toFixed(0)}m`, 310, 600, 17, '#d8e6ee');
    text(S.reeling ? 'REELING…' : 'hold to reel', 742, 600, 17, S.reeling ? '#7fd0a0' : '#cdbf9f', 'right', true);
  }
}
function drawTitle() {
  ctx.fillStyle = 'rgba(6,18,30,0.45)'; ctx.fillRect(0, 0, W, H);
  panel(340, 128, 600, 430, 0.92);
  text('LANTERN TIDE', 640, 212, 58, '#ffd98a', 'center', true);
  text('Night Fishing at Glasswater Bay', 640, 250, 24, '#e8dcc0', 'center');
  drawFishShape(640, 312, 150, '#e08a4c', '#a34d1e', false, 1);
  const lines = [
    'Hold SPACE / mouse to charge, release to cast.',
    'Tap the instant the bobber dives with a !',
    'Hold to reel. Ease off when it runs and the line',
    'burns red — or it snaps and the fish is gone.',
    'Log all 12 species, sell at the dock shop,',
    'upgrade rod, lure and line before the lantern dies.',
  ];
  lines.forEach((l, i) => text(l, 640, 376 + i * 27, 19, '#d8e6ee', 'center'));
  ctx.fillStyle = '#c96f2e'; rr2(520, 548 - 52, 240, 52, 12); ctx.fill();
  text('CAST OFF  (Enter)', 640, 530, 22, '#fff6dd', 'center', true);
}
function drawCaught() {
  const c = S.lastCatch; if (!c) return;
  const sp = SPECIES[c.sp];
  panel(760, 150, 440, 330, 0.94);
  text(c.isNew ? 'NEW SPECIES!' : 'CAUGHT!', 980, 202, 30, RARITY_COL[sp[1]], 'center', true);
  drawFishShape(980, 268, 190, sp[4], sp[5], false, 1);
  text(sp[0], 980, 348, 30, '#fff3cf', 'center', true);
  text(`${RARITY[sp[1]]} · ${c.kg.toFixed(2)} kg · worth ${c.value} coins`, 980, 380, 18, RARITY_COL[sp[1]], 'center');
  text(sp[8], 980, 410, 16, '#cdbf9f', 'center');
  text(`In the basket: ${S.basket.length} fish · caught today ${S.caught}`, 980, 442, 16, '#d8e6ee', 'center');
  text('Press SPACE to cast again', 980, 468, 17, '#ffe9a8', 'center', true);
}
function drawLog() {
  ctx.fillStyle = 'rgba(6,18,30,0.62)'; ctx.fillRect(0, 0, W, H);
  panel(190, 70, 900, 580, 0.96);
  text('CATCH LOG — Glasswater Bay', 640, 122, 32, '#ffd98a', 'center', true);
  text(`Species logged ${Object.keys(S.log).length}/12 · total caught ${S.caught} · escaped ${S.escaped}`, 640, 152, 18, '#cdbf9f', 'center');
  SPECIES.forEach((sp, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 232 + col * 292, y = 182 + row * 108;
    const e = S.log[i];
    ctx.fillStyle = e ? 'rgba(255,217,138,0.10)' : 'rgba(255,255,255,0.04)';
    rr2(x, y, 272, 96, 10); ctx.fill();
    ctx.strokeStyle = e ? RARITY_COL[sp[1]] : 'rgba(255,255,255,0.14)'; ctx.stroke();
    drawFishShape(x + 68, y + 42, 84, e ? sp[4] : '#33475a', e ? sp[5] : '#22303e', false, e ? 1 : 0.8);
    text(e ? sp[0] : '???', x + 122, y + 36, 18, e ? '#fff3cf' : '#7d8b96', 'left', true);
    text(RARITY[sp[1]], x + 122, y + 58, 14, RARITY_COL[sp[1]]);
    text(e ? `x${e.count} · best ${e.best.toFixed(2)} kg` : 'not yet caught', x + 122, y + 80, 14, '#d8e6ee');
  });
  text('Press L or Esc to return to the pier', 640, 632, 17, '#ffe9a8', 'center');
}
function shopRows() {
  const rows = [];
  RODS.forEach((r, i) => rows.push({ kind: 'rod', i, name: r[0], price: r[1], desc: r[2], owned: i <= S.rod, current: i === S.rod }));
  LURES.forEach((r, i) => rows.push({ kind: 'lure', i, name: r[0], price: r[1], desc: r[2], owned: i <= S.lure, current: i === S.lure }));
  LINES.forEach((r, i) => rows.push({ kind: 'line', i, name: r[0], price: r[1], desc: r[2], owned: i <= S.line, current: i === S.line }));
  return rows;
}
function drawShop() {
  ctx.fillStyle = 'rgba(6,18,30,0.62)'; ctx.fillRect(0, 0, W, H);
  panel(250, 56, 780, 608, 0.96);
  const basketVal = S.basket.reduce((a, f) => a + f.value, 0);
  text('DOCK SHOP', 640, 108, 34, '#ffd98a', 'center', true);
  text(`Coins ${S.coins} · basket ${S.basket.length} fish worth ${basketVal}c — press S to sell`, 640, 140, 18, '#e8dcc0', 'center');
  const rows = shopRows();
  rows.forEach((r, idx) => {
    const col = idx < 4 ? 0 : idx < 8 ? 1 : 2, row = idx % 4;
    const x = 286 + col * 252, y = 168 + row * 104;
    const sel = idx === S.shopSel;
    ctx.fillStyle = sel ? 'rgba(255,217,138,0.18)' : 'rgba(255,255,255,0.05)';
    rr2(x, y, 236, 92, 10); ctx.fill();
    ctx.strokeStyle = sel ? '#ffd98a' : 'rgba(255,255,255,0.16)'; ctx.lineWidth = sel ? 2.5 : 1.2; ctx.stroke();
    text(['ROD', 'LURE', 'LINE'][col], x + 14, y + 24, 12, '#cdbf9f', 'left', true);
    text(r.name, x + 14, y + 48, 18, r.current ? '#7fd0a0' : '#fff3cf', 'left', true);
    text(r.current ? 'EQUIPPED' : r.owned ? 'owned' : `${r.price} coins`, x + 14, y + 72, 15,
         r.current ? '#7fd0a0' : S.coins >= r.price ? '#ffe9a8' : '#e88a7a');
  });
  const sel = shopRows()[S.shopSel];
  text(sel.desc, 640, 606, 18, '#d8e6ee', 'center');
  text('Arrows choose · Enter buy/equip · S sell basket · B/Esc back', 640, 640, 16, '#cdbf9f', 'center');
}
function drawDayEnd() {
  ctx.fillStyle = 'rgba(6,18,30,0.58)'; ctx.fillRect(0, 0, W, H);
  panel(370, 150, 540, 400, 0.95);
  text('THE LANTERN DIES', 640, 224, 36, '#ffd98a', 'center', true);
  text(`Day ${S.day} at Glasswater Bay is done.`, 640, 262, 20, '#e8dcc0', 'center');
  const rows = [
    ['Fish caught (all days)', S.caught],
    ['Species in the log', `${Object.keys(S.log).length} / 12`],
    ['Sold at the dock tonight', `${S.daySold || 0} coins`],
    ['Coins in your pocket', S.coins],
    ['Quests complete', `${S.questDone.size} / ${QUESTS.length}`],
  ];
  rows.forEach((r, i) => {
    text(r[0], 450, 322 + i * 38, 19, '#d8e6ee');
    text(String(r[1]), 830, 322 + i * 38, 19, '#ffe9a8', 'right', true);
  });
  text('Press Enter for another evening', 640, 532, 19, '#7fd0a0', 'center', true);
}
function draw() {
  drawScene();
  if (S.mode === 'title') { drawHUD(); drawTitle(); return; }
  drawHUD();
  if (S.mode === 'caught') drawCaught();
  else if (S.mode === 'log') drawLog();
  else if (S.mode === 'shop') drawShop();
  else if (S.mode === 'dayend') drawDayEnd();
}

// ------------------------------------------------------------------- input
function press() {
  audio();
  if (S.mode === 'title') { S.mode = 'idle'; say('Hold to charge your cast.'); return; }
  if (S.mode === 'caught') { S.mode = 'idle'; return; }
  if (S.mode === 'dayend') { nextDay(); return; }
  if (S.mode === 'idle') startCharge();
  else if (S.mode === 'bite') hookFish();
  else if (S.mode === 'fighting') S.reeling = true;
}
function release() {
  if (S.mode === 'charging') releaseCast();
  S.reeling = false;
}
addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter') { e.preventDefault(); if (S.mode === 'shop' && k === 'enter') buySelected(); else press(); }
  else if (k === 'l') { if (S.mode === 'log') S.mode = 'idle'; else if (['idle', 'caught'].includes(S.mode)) S.mode = 'log'; }
  else if (k === 'b') { if (S.mode === 'shop') S.mode = 'idle'; else if (['idle', 'caught'].includes(S.mode)) S.mode = 'shop'; }
  else if (k === 'escape') { if (['log', 'shop'].includes(S.mode)) S.mode = 'idle'; }
  else if (k === 'm') { S.muted = !S.muted; say(S.muted ? 'Sound off.' : 'Sound on.'); }
  else if (k === 's' && S.mode === 'shop') { const v = sellBasket(); say(v ? `Sold the basket for ${v} coins.` : 'Basket is empty.'); }
  else if (S.mode === 'shop' && k.startsWith('arrow')) {
    e.preventDefault();
    if (k === 'arrowdown') S.shopSel = Math.min(11, S.shopSel + 1);
    if (k === 'arrowup') S.shopSel = Math.max(0, S.shopSel - 1);
    if (k === 'arrowright') S.shopSel = Math.min(11, S.shopSel + 4);
    if (k === 'arrowleft') S.shopSel = Math.max(0, S.shopSel - 4);
  }
});
addEventListener('keyup', e => { if (e.key === ' ') release(); });
canvas.addEventListener('pointerdown', e => { e.preventDefault(); press(); });
addEventListener('pointerup', () => release());
function buySelected() {
  const r = shopRows()[S.shopSel];
  if (r.current) return;
  if (!r.owned) {
    if (S.coins < r.price) { say('Not enough coins — sell the basket first (S).'); tone(220, 0.2, 'sine', 0.07, 160); return; }
    S.coins -= r.price;
  }
  if (r.kind === 'rod') S.rod = r.i; else if (r.kind === 'lure') S.lure = r.i; else S.line = r.i;
  chime(false); say(`${r.name} equipped.`);
}

// ------------------------------------------------------- deterministic shots
function setupShot() {
  if (!SHOT) return;
  S.day = 2; S.coins = 184; S.casts = 14; S.caught = 9; S.escaped = 2;
  S.rod = 1; S.lure = 1; S.line = 1; S.clock = 0.42;
  [[0, 3, 0.52], [1, 2, 1.21], [2, 1, 2.34], [3, 1, 1.87], [5, 1, 3.12], [6, 1, 2.05]]
    .forEach(([i, c, b]) => { S.log[i] = { count: c, best: b }; });
  S.basket = [{ sp: 2, kg: 2.34, value: 21 }, { sp: 5, kg: 3.12, value: 52 }, { sp: 1, kg: 1.21, value: 11 }];
  S.questDone = new Set([0, 1]);
  if (SHOT === 'cast') {
    S.mode = 'waiting';
    S.bobber = { x: 902, y: WATER_Y + 92, landed: true };
    ripple(902, WATER_Y + 92, 40); ripple(902, WATER_Y + 92, 24);
    say('The bobber settles over deep water. Watch it…');
  } else if (SHOT === 'fight') {
    S.mode = 'fighting';
    S.bobber = { x: 880, y: WATER_Y + 80, landed: true };
    S.fish = { sp: 7, kg: 6.84, value: 88, dist: 46, tension: 0.72, stamina: 0.55, run: 1.2, x: 880, y: WATER_Y + 88 };
    S.reeling = true;
    burst(880, WATER_Y + 14, 18, '#cfe8f2');
  } else if (SHOT === 'catch') {
    S.mode = 'caught';
    S.lastCatch = { sp: 9, kg: 5.47, value: 164, isNew: true, at: 0 };
    S.log[9] = { count: 1, best: 5.47 }; S.caught = 10;
    S.basket.push({ sp: 9, kg: 5.47, value: 164 });
  } else if (SHOT === 'log') {
    S.mode = 'log';
  } else if (SHOT === 'shop') {
    S.mode = 'shop'; S.shopSel = 6;
  }
}
setupShot();
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!SHOT) update(dt); else { S.t += dt; S.particles = S.particles.filter(p => (p.life -= dt) > 0); }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__lanternTide = S;   // handy for playtests; harmless in the browser
