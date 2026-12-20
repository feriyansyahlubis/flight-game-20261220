// ============================================================================
// REDWALL COURIER — game.js
// Game state, flight model, objectives, weather effects, career persistence,
// board/menus, input, juice (particles, shake, hit-stop, tweens, floaters).
// Rendering lives in render.js; campaign tables live in data.js.
// ============================================================================
import { AIRCRAFT, WEATHER_FRONTS, SORTIES, REFITS, FEATS } from './data.js';
import { drawScene, riverCenterX, terrainHeightFt, clamp, lerp, VIEW_W, VIEW_H } from './render.js';
import { ensureAudio, setEngineSound, setWindSound, toggleMute, isMuted, sfx } from './audio.js';

// ------------------------------------------------------------- campaign totals
// Title/dossier numbers are counted from the data tables, never typed twice.
export function campaignTotals() {
  return {
    sorties: SORTIES.length,
    objectives: SORTIES.reduce((n, s) => n + s.objectives.length, 0),
    fronts: WEATHER_FRONTS.length,
    aircraft: AIRCRAFT.length,
    refits: REFITS.length,
    feats: FEATS.length,
  };
}

// ---------------------------------------------------------------- persistence
const SAVE_KEY = 'redwall-courier-save-v1';
function defaultCareer() {
  return {
    credits: 650, unlockedSortie: 0, completed: [], ownedAircraft: ['wren'],
    selectedAircraft: 'wren', ownedRefits: [], feats: [], log: [],
    counters: {}, bestScore: 0, fuelLoadPct: 100,
    damage: { wing: 0, engine: 0, tail: 0, gear: 0 },
  };
}
function loadCareer() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return { ...defaultCareer(), ...JSON.parse(raw) };
  } catch (e) { /* private mode: play session-only */ }
  return defaultCareer();
}
const career = loadCareer();
function saveCareer() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(career)); } catch (e) { /* ignore */ }
}
function counter(name, add = 1) {
  career.counters[name] = (career.counters[name] || 0) + add;
  return career.counters[name];
}

// ------------------------------------------------------------------- state
const params = new URLSearchParams(location.search);
const G = {
  mode: 'title', // title | board | flight | pause | help | debrief | gameover
  boardTab: 'sorties', selectedSortie: 0, frozen: false,
  time: 0, seed: Number(params.get('seed') || 7), sortieIndex: 0,
  front: WEATHER_FRONTS[0], aircraft: AIRCRAFT[0],
  plane: freshPlane(), objectives: [], objIndex: 0, strips: [], courseLength: 6000,
  tankL: 0, tankMax: 600, fuelL: 220, fuelMax: 220, dropRadius: 42,
  damage: { wing: 0, engine: 0, tail: 0, gear: 0, ...(career.damage || {}) },
  particles: [], floaters: [], radio: [], recorder: [], drops: [],
  trauma: 0, flash: 0, flashColor: '255,120,60', hitStop: 0, timeScale: 1,
  score: 0, displayScore: 0, credits: career.credits, view: 'chase',
  scooping: false, stalled: false, stripClosed: false, diverted: false,
  muted: false, sortieTime: 0, objectivesDone: 0, lastGrade: null,
  closureAnnounced: false, birdTimer: 26, alarmTimer: 0, scoopHintTimer: 0,
};
function freshPlane() {
  return {
    x: 0, yFt: 0, z: -330, speedKt: 0, heading: 90, bank: 0, pitch: 0,
    throttle: 0, gear: 1, flaps: false, vsFpm: 0, vx: 0, airborne: false,
  };
}
const keys = new Set();
let mouseSteer = null; // {bank, pitch} while pointer is down / moved recently
const tweens = [];

// ------------------------------------------------------------- juice helpers
export function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
export function easeOutBack(t) { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
export function lerpAngle(a, b, t) { return a + (b - a) * t; }
function tween(obj, prop, to, duration, ease = easeOutCubic, onDone = null) {
  tweens.push({ obj, prop, from: obj[prop], to, duration, elapsed: 0, ease, onDone });
}
function updateTweens(dt) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.elapsed += dt;
    const t = clamp(tw.elapsed / tw.duration, 0, 1);
    tw.obj[tw.prop] = lerp(tw.from, tw.to, tw.ease(t));
    if (t >= 1) { tweens.splice(i, 1); if (tw.onDone) tw.onDone(); }
  }
}
function addTrauma(amount) { G.trauma = clamp(G.trauma + amount, 0, 1); }
function screenFlash(color, amount) { G.flashColor = color; G.flash = Math.max(G.flash, amount); }
function hitStop(seconds) { G.hitStop = Math.max(G.hitStop, seconds); G.timeScale = 0.08; }

function spawnParticles(x, yFt, z, color, count, speed, size, life, gravityFt = 0) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * speed;
    G.particles.push({
      x, yFt, z, vx: Math.cos(a) * r, vyFt: (Math.random() - 0.25) * speed * 3.2,
      vz: Math.sin(a) * r, gravityFt, life: life * (0.6 + Math.random() * 0.7),
      maxLife: life, color, size: size * (0.6 + Math.random() * 0.9), screen: false,
    });
  }
}
function spawnScreenBurst(sx, sy, color, count = 22) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, r = 60 + Math.random() * 240;
    G.particles.push({
      screen: true, sx, sy, vx: Math.cos(a) * r, vy: Math.sin(a) * r - 70,
      life: 0.7 + Math.random() * 0.5, maxLife: 1.1, color, size: 3 + Math.random() * 5,
    });
  }
}
function addFloater(text, color = '#ffd24d', size = 40, sx = VIEW_W / 2, sy = 250) {
  G.floaters.push({ text, color, size, sx, sy, life: 1.7, maxLife: 1.7, popScale: 0.4 });
  const f = G.floaters[G.floaters.length - 1];
  tween(f, 'popScale', 1, 0.45, easeOutBack);
}
function radio(message) {
  const t = Math.floor(G.sortieTime);
  const stamp = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  G.radio.push(`[${stamp}] ${message}`);
  if (G.radio.length > 7) G.radio.shift();
  sfx.radio();
}
function addScore(points, label) {
  G.score += points;
  tween(G, 'displayScore', G.score, 0.7, easeOutCubic);
  if (label) addFloater(`${label} +${points}`, '#ffd24d', 38);
}

// ------------------------------------------------------------ effective stats
function effectiveStats() {
  const base = AIRCRAFT.find(a => a.id === career.selectedAircraft) || AIRCRAFT[0];
  const sum = { power: 0, tank: 0, fuel: 0, armor: 0, handling: 0, scoop: 0, dropRadius: 0, gear: 0, drag: 0 };
  for (const id of career.ownedRefits) {
    const refit = REFITS.find(r => r.id === id);
    if (refit) sum[refit.stat] += refit.amount;
  }
  return {
    aircraft: base,
    maxSpeedKt: base.speedKt * (1 + sum.power * 0.55 + sum.drag),
    power: 1 + sum.power,
    tankMax: base.tankL + sum.tank,
    fuelMax: base.fuelL + sum.fuel,
    armor: base.armor + sum.armor,
    handling: base.handling + sum.handling,
    scoopRate: base.scoopRate + sum.scoop,
    dropRadius: 42 + sum.dropRadius,
    gearStrength: 1 + sum.gear,
  };
}
// Honest fuel planner: route length, climb + cruise burn, 25% reserve rule.
function fuelPlan(sortieIndex) {
  const stats = effectiveStats();
  const sortie = SORTIES[sortieIndex];
  const routeM = layoutSortie(sortieIndex).courseLength + 330 + 350; // start offset + approach
  const cruiseMin = routeM / (100 * 0.514) / 60;
  // Measured in flight: ~0.45 L/s at cruise throttle = 27 L/min, +8 L per scoop climb.
  const burnL = Math.round(cruiseMin * 27 + sortie.objectives.filter(o => o.kind === 'scoop').length * 8 + 10);
  const loadL = Math.round(stats.fuelMax * career.fuelLoadPct / 100);
  const reserveL = loadL - burnL;
  return { routeKm: (routeM / 1000).toFixed(1), burnL, loadL, reserveL, ok: reserveL >= stats.fuelMax * 0.18, tight: reserveL >= 0 };
}

// -------------------------------------------------------------- sortie setup
function layoutSortie(index) {
  const sortie = SORTIES[index];
  // First objective 1.7 km out (climb room after takeoff); the landing strip
  // sits 2.55 km past the previous objective so a gentle final is flyable.
  let z = 1700;
  const objectives = sortie.objectives.map((o, i) => {
    const placed = { ...o, z, done: false, missed: false, fireHealth: o.kind === 'drop' ? 1 : undefined };
    const next = sortie.objectives[i + 1];
    z += next && next.kind === 'land' ? 2550 : 1180;
    return placed;
  });
  const landObj = objectives[objectives.length - 1];
  const stripName = landObj.label.replace(/^Land (at )?/, '').replace(/ landing$/, ' Strip');
  const strips = [
    { name: 'Redwall Strip', x: 0, z: 0, home: true },
    { name: stripName.includes('Strip') ? stripName : 'Coyote Strip', x: landObj.x, z: landObj.z, destination: true },
    { name: 'Dry Wash Alternate', x: landObj.x > 0 ? -70 : 70, z: landObj.z + 1550, alternate: true },
  ];
  return { objectives, strips, courseLength: landObj.z + 700 };
}

function startSortie(index) {
  const stats = effectiveStats();
  const sortie = SORTIES[index];
  const layout = layoutSortie(index);
  G.sortieIndex = index; G.selectedSortie = index;
  G.front = WEATHER_FRONTS.find(f => f.id === sortie.front) || WEATHER_FRONTS[0];
  G.aircraft = stats.aircraft;
  G.objectives = layout.objectives; G.strips = layout.strips;
  G.courseLength = layout.courseLength; G.objIndex = 0; G.objectivesDone = 0;
  G.plane = freshPlane();
  G.tankMax = stats.tankMax; G.tankL = 0;
  G.fuelMax = stats.fuelMax;
  G.fuelL = Math.round(stats.fuelMax * career.fuelLoadPct / 100);
  G.dropRadius = stats.dropRadius;
  G.score = 0; G.displayScore = 0; G.sortieTime = 0;
  G.particles = []; G.floaters = []; G.radio = []; G.recorder = []; G.drops = [];
  G.trauma = 0; G.flash = 0; G.stripClosed = false; G.diverted = false;
  G.closureAnnounced = false; G.lastGrade = null; G.scooping = false;
  G.mode = 'flight';
  showOverlay(null);
  radio(`Redwall Tower: ${sortie.name}. ${G.front.name} — ${G.front.brief}`);
  radio('Throttle up (Shift), rotate at 58 kt. Good hunting.');
  updateBoard();
}

// Attract tableau behind title/board: the plane cruises the canyon alone.
function setupAttract() {
  const layout = layoutSortie(0);
  G.objectives = layout.objectives; G.strips = layout.strips;
  G.courseLength = layout.courseLength; G.objIndex = 0;
  G.front = WEATHER_FRONTS[0];
  G.aircraft = effectiveStats().aircraft;
  G.tankMax = effectiveStats().tankMax; G.tankL = G.tankMax * 0.55;
  G.fuelMax = effectiveStats().fuelMax; G.fuelL = G.fuelMax * 0.8;
  G.plane = { ...freshPlane(), x: -18, yFt: 820, z: 620, speedKt: 124, throttle: 0.72, gear: 0, airborne: true, heading: 92 };
  G.radio = ['[00:00] Redwall Tower: evening traffic, canyon is yours.'];
  G.score = 0; G.displayScore = 0;
}

// Screenshot tableaux (?scene=cover|cockpit|board|fire) — real game state,
// frozen mid-flight so renders are reproducible.
function setupScene(scene) {
  setupAttract();
  G.frozen = true;
  G.mode = 'flight';
  G.sortieIndex = 7; G.score = 2450; G.displayScore = 2450; G.credits = Math.max(career.credits, 2450);
  G.front = WEATHER_FRONTS.find(f => f.id === 'smoke');
  G.objectives = [
    { kind: 'ring', label: 'Smoke gate ring', x: 0, altFt: 845, z: 1420, done: false },
    { kind: 'drop', label: 'Hit the fire line', x: 148, altFt: 260, z: 2350, done: false, fireHealth: 1 },
    { kind: 'land', label: 'Land at Coyote Strip', x: 40, altFt: 0, z: 3500, done: false },
  ];
  G.strips = [
    { name: 'Redwall Strip', x: 0, z: 0, home: true },
    { name: 'Coyote Strip', x: 40, z: 3650, destination: true },
    { name: 'Dry Wash Alternate', x: -70, z: 5200, alternate: true },
  ];
  G.courseLength = 4350; G.objIndex = 0;
  G.plane = { ...freshPlane(), x: 6, yFt: 765, z: 1060, speedKt: 128, throttle: 0.74, gear: 0, airborne: true, heading: 93, bank: 0.10, pitch: 0.06, vsFpm: 240 };
  G.tankL = G.tankMax * 0.68; G.fuelL = G.fuelMax * 0.78;
  G.radio = ['[04:12] Tower: fire line at the bend, wind 12 kt.', '[04:20] You: ring in sight, tank two-thirds.'];
  G.time = 12.4; G.sortieTime = 260;
  if (scene === 'cockpit') G.view = 'cockpit';
  if (scene === 'fire') {
    G.objIndex = 1;
    G.objectives[0].done = true;
    G.plane = { ...G.plane, x: 70, yFt: 340, z: 1750, speedKt: 112, heading: 96, bank: -0.14, pitch: -0.10, vsFpm: -420, gear: 0 };
    G.tankL = G.tankMax;
    G.radio = ['[06:03] Tower: smoke closing Coyote — divert or push?', '[06:09] You: pushing. Dropping on the fire line.'];
    G.stripClosed = true;
  }
  if (scene === 'board') {
    G.frozen = false; G.mode = 'board'; G.boardTab = 'sorties'; G.selectedSortie = 7;
    career.credits = Math.max(career.credits, 2450); G.credits = career.credits;
    career.unlockedSortie = Math.max(career.unlockedSortie, 9);
    career.completed = [...new Set([...career.completed, 0, 1, 2, 3, 4, 5, 6])];
    career.feats = [...new Set([...career.feats, 'first-flight', 'ring-runner', 'scoop-hand', 'firehand', 'greased'])];
    showOverlay('board'); updateBoard();
  } else {
    showOverlay(null);
  }
}

// --------------------------------------------------------------- objectives
function currentObjective() { return G.objectives[G.objIndex] || null; }

function completeObjective(obj, points, label) {
  obj.done = true;
  G.objectivesDone++;
  addScore(points, label);
  spawnScreenBurst(VIEW_W / 2, 300, '#ffd24d', 26);
  sfx.objective();
  radio(`${obj.label} — complete.`);
  G.objIndex++;
  const next = currentObjective();
  if (next) radio(`Next: ${next.label}.`);
  checkFeats();
}
function missObjective(obj) {
  obj.done = true; obj.missed = true;
  addFloater('OBJECTIVE MISSED', '#ff8a5a', 36);
  radio(`${obj.label} — missed. Press on.`);
  sfx.alarm();
  G.objIndex++;
}

function dropWater() {
  if (G.mode !== 'flight' || G.tankL < 80 || !G.plane.airborne) {
    if (G.mode === 'flight') { addFloater(G.tankL < 80 ? 'TANK EMPTY — SCOOP THE RIVER' : 'AIRBORNE ONLY', '#9fd8e8', 30); }
    return;
  }
  const P = G.plane;
  // Ballistic impact, same integration as the predictor in render.js.
  let x = P.x, yFt = P.yFt - 12, z = P.z + 14;
  let vx = P.vx; const vz = P.speedKt * 0.514; let vy = P.vsFpm / 60;
  while (yFt > 0) { const dt = 0.05; vy -= 32.2 * dt; x += vx * dt; yFt += vy * dt; z += vz * dt; }
  const litres = Math.round(G.tankL);
  G.tankL = 0;
  G.drops.push({ x, z, litres, timer: 0.85 });
  for (let i = 0; i < 90; i++) {
    G.particles.push({
      x: P.x + (Math.random() - 0.5) * 7, yFt: P.yFt - 14, z: P.z + Math.random() * 26,
      vx: P.vx * 0.7 + (Math.random() - 0.5) * 5, vyFt: -60 - Math.random() * 90,
      vz: vz * 0.92, gravityFt: 32.2, life: 1.5, maxLife: 1.5,
      color: i % 3 ? '#7dd8f0' : '#d8f6ff', size: 2.6 + Math.random() * 2.4, screen: false,
    });
  }
  sfx.drop();
  addFloater(`DROPPED ${litres} L`, '#7df0ff', 34);
  radio(`Water away — ${litres} litres.`);
}

function resolveDrop(drop) {
  spawnParticles(drop.x, 26, drop.z, '#aee8f8', 70, 17, 3.4, 1.2, 20);
  spawnParticles(drop.x, 14, drop.z, '#e8d8b8', 34, 12, 3, 1.0, 12);
  sfx.splash();
  const obj = currentObjective();
  if (obj && obj.kind === 'drop') {
    const dist = Math.hypot(drop.x - obj.x, drop.z - obj.z);
    if (dist <= G.dropRadius + 46) {
      obj.fireHealth = 0;
      counter('fires'); counter('dropsHit');
      spawnParticles(obj.x, 60, obj.z, '#ffffff', 60, 13, 4, 1.6, -6);
      sfx.douse(); hitStop(0.07); addTrauma(0.16); screenFlash('160,230,255', 0.5);
      completeObjective(obj, 420, 'FIRE DOUSED');
      return;
    }
    addFloater(`MISS BY ${Math.round(dist)} M`, '#ffb347', 34);
    radio('Drop missed the fire. Scoop again if you can.');
  }
}

// ------------------------------------------------------------ landing grades
function gradeLanding(sinkFpm, centerOffset, speedKt, strip) {
  let points = 100;
  points -= clamp((Math.abs(sinkFpm) - 160) / 11, 0, 46);
  points -= clamp(Math.abs(centerOffset) * 1.2, 0, 30);
  points -= clamp((speedKt - 76) * 0.55, 0, 24);
  if (G.stripClosed && strip.destination) points -= 12; // pushing through smoke
  if (G.damage.gear > 0.55) points -= 14;
  const grade = points >= 88 ? 'S' : points >= 72 ? 'A' : points >= 52 ? 'B' : 'C';
  return { grade, points: Math.round(clamp(points, 5, 100)) };
}

function finishSortie(gradeInfo, strip) {
  const sortie = SORTIES[G.sortieIndex];
  const total = G.objectives.length;
  const frac = G.objectivesDone / total;
  const gradeBonus = { S: 500, A: 360, B: 220, C: 110 }[gradeInfo.grade];
  addScore(gradeBonus, `LANDING ${gradeInfo.grade}`);
  const pay = Math.round(sortie.pay * (0.45 + 0.55 * frac) + gradeBonus * 0.4);
  career.credits += pay; G.credits = career.credits;
  if (!career.completed.includes(G.sortieIndex)) career.completed.push(G.sortieIndex);
  career.unlockedSortie = Math.max(career.unlockedSortie, Math.min(SORTIES.length - 1, G.sortieIndex + 1));
  career.bestScore = Math.max(career.bestScore, G.score);
  counter('sortiesDone'); counter('landings');
  if (gradeInfo.grade === 'S') counter('sLandings');
  if (gradeInfo.grade === 'S' || gradeInfo.grade === 'A') counter('aLandings');
  if (gradeInfo.grade === 'C') counter('cLandings');
  if (G.front.id === 'cross') counter('crosswindLandings');
  if (G.sortieIndex === 4) counter('devilDone');
  if (G.front.id === 'smoke') counter('smokeDone');
  if (G.sortieIndex === 8) counter('nightDone');
  if (G.sortieIndex === 10) counter('crownDone');
  if (G.diverted) counter('diverts');
  if (G.stripClosed && strip.destination) counter('pushes');
  const fuelFrac = G.fuelMax ? G.fuelL / G.fuelMax : 0;
  if (fuelFrac >= 0.4) counter('frugal');
  if (fuelFrac < 0.08) counter('onFumes');
  const totalDamage = G.damage.wing + G.damage.engine + G.damage.tail + G.damage.gear;
  if (totalDamage < 0.04) counter('untouched');
  if (totalDamage > 1.5) counter('scarred');
  career.log.unshift(`${sortie.name}: grade ${gradeInfo.grade}, ${G.objectivesDone}/${total} objectives, +${pay} cr`);
  career.log = career.log.slice(0, 30);
  saveCareer();
  G.lastGrade = gradeInfo;
  G.mode = 'debrief';
  const campaignWon = career.completed.length >= SORTIES.length;
  showDebrief(gradeInfo, pay, campaignWon);
  if (campaignWon) { sfx.win(); counter('campaignWon'); }
  else sfx.win();
  checkFeats();
  updateBoard();
}

function gameOver(reason) {
  G.mode = 'gameover';
  addTrauma(0.9); screenFlash('255,90,40', 0.9); hitStop(0.12);
  spawnParticles(G.plane.x, Math.max(24, G.plane.yFt), G.plane.z + 20, '#ff7a2a', 90, 22, 4, 1.8, 24);
  spawnParticles(G.plane.x, Math.max(24, G.plane.yFt), G.plane.z + 20, '#4a4048', 50, 14, 6, 2.4, -4);
  sfx.lose(); sfx.thud();
  career.log.unshift(`${SORTIES[G.sortieIndex].name}: lost — ${reason}`);
  career.log = career.log.slice(0, 30);
  saveCareer();
  document.getElementById('gameover-reason').textContent = reason;
  showOverlay('gameover');
}

// --------------------------------------------------------------------- feats
const FEAT_CHECKS = {
  'first-flight': c => c.sortiesDone >= 1, 'ring-runner': c => c.rings >= 5, 'ring-ace': c => c.rings >= 25,
  'scoop-hand': c => c.scoops >= 3, 'river-rat': c => c.scoops >= 15, 'firehand': c => c.fires >= 3,
  'firebreaker': c => c.fires >= 15, 'mailman': c => c.deliveries >= 5, 'postmaster': c => c.deliveries >= 15,
  'shutterbug': c => c.photos >= 4, 'greased': c => c.sLandings >= 1, 'smooth': c => c.aLandings >= 5,
  'hardy': c => c.cLandings >= 1, 'thermal-rider': c => c.thermalFt >= 2000, 'high-flyer': c => c.maxAlt >= 3500,
  'low-rider': c => c.lowScoop >= 1, 'speedster': c => c.maxSpeed >= 160, 'slow-boat': c => c.slowLanding >= 1,
  'crosswind-pro': c => c.crosswindLandings >= 1, 'devil-dancer': c => c.devilDone >= 1,
  'smoke-jumper': c => c.smokeDone >= 1, 'diverted': c => c.diverts >= 1, 'pushed': c => c.pushes >= 1,
  'frugal': c => c.frugal >= 1, 'on-fumes': c => c.onFumes >= 1, 'rich': () => career.credits >= 5000,
  'collector': () => career.ownedAircraft.length >= 3, 'fleet': () => career.ownedAircraft.length >= 6,
  'tinkerer': () => career.ownedRefits.length >= 6, 'master-rigger': () => career.ownedRefits.length >= 20,
  'halfway': c => c.sortiesDone >= 7, 'crowned': () => career.completed.length >= SORTIES.length,
  'untouched': c => c.untouched >= 1, 'scarred': c => c.scarred >= 1, 'night-owl': c => c.nightDone >= 1,
  'crown-fire': c => c.crownDone >= 1,
};
function checkFeats() {
  for (const feat of FEATS) {
    if (career.feats.includes(feat.id)) continue;
    const check = FEAT_CHECKS[feat.id];
    if (check && check(career.counters)) {
      career.feats.push(feat.id);
      addFloater(`★ FEAT: ${feat.name}`, '#ffe97a', 34, VIEW_W / 2, 340);
      sfx.feat(); saveCareer();
    }
  }
}

// -------------------------------------------------------------- flight model
function damageSurface(part, amount, why) {
  const stats = effectiveStats();
  const dealt = amount / stats.armor;
  G.damage[part] = clamp(G.damage[part] + dealt, 0, 1);
  career.damage = { ...G.damage }; saveCareer(); // damage carries between sorties, even across reloads
  addTrauma(clamp(dealt * 1.6, 0.08, 0.55));
  screenFlash('255,110,50', 0.55);
  radio(`Damage: ${part} — ${why}.`);
  if (G.damage.wing >= 1 || G.damage.engine >= 1 || G.damage.tail >= 1) {
    gameOver(`The ${part} gave way over the canyon.`);
  }
}

function stepFlight(dt) {
  const P = G.plane, stats = effectiveStats();
  G.sortieTime += dt;
  // --- control inputs (keyboard, or mouse/touch steer while held) ---
  let bankInput = 0, pitchInput = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) bankInput -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) bankInput += 1;
  if (keys.has('ArrowUp')) pitchInput += 1;
  if (keys.has('ArrowDown')) pitchInput -= 1;
  if (mouseSteer) { bankInput = mouseSteer.bank; pitchInput = mouseSteer.pitch; }
  if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyW')) P.throttle = clamp(P.throttle + dt * 0.55, 0, 1);
  if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyS')) P.throttle = clamp(P.throttle - dt * 0.7, 0, 1);

  const engineHealth = 1 - G.damage.engine * 0.55;
  const fuelFlow = G.fuelL > 0 ? 1 : 0;
  const authority = stats.handling * (P.airborne ? 1 : 0.25);
  const wingPull = G.damage.wing * 0.16;
  P.bank = lerp(P.bank, clamp(bankInput, -1, 1) * 0.85 * authority + wingPull, 1 - Math.pow(0.02, dt));
  P.pitch = lerp(P.pitch, clamp(pitchInput, -1, 1) * 0.78 * authority + Math.sin(G.time * 7) * G.damage.tail * 0.05, 1 - Math.pow(0.03, dt));

  // --- speed: throttle vs drag, climb penalty, flap/gear/scoop drag ---
  const targetSpeed = P.throttle * stats.maxSpeedKt * engineHealth * fuelFlow;
  const dragKt = (P.flaps ? 13 : 0) + (P.gear > 0.5 && P.airborne ? 9 : 0) + (G.scooping ? 16 : 0)
    + Math.max(0, P.pitch) * 26 - Math.min(0, P.pitch) * 18;
  const accel = (targetSpeed - dragKt - P.speedKt) * (P.airborne ? 0.22 : 0.34) * stats.power;
  P.speedKt = clamp(P.speedKt + accel * dt * 3.2, 0, 205);
  if (!P.airborne && P.throttle < 0.08) P.speedKt = Math.max(0, P.speedKt - 26 * dt); // brakes / rolling friction

  // --- fuel burn (honest: full throttle drinks) ---
  if (G.fuelL > 0) G.fuelL = Math.max(0, G.fuelL - (0.10 + P.throttle * 0.52) * dt * (2 - engineHealth));
  if (G.fuelL <= 0 && !P.airborne && P.speedKt < 4) { gameOver('Out of fuel on the strip. The planner warned you.'); return; }

  // --- vertical: pitch lift, stall, thermals, ground effect ---
  const stallSpeed = P.flaps ? 46 : 54;
  G.stalled = P.airborne && P.speedKt < stallSpeed;
  let vs = P.pitch * P.speedKt * 21;
  if (P.airborne && P.speedKt < 78) vs -= (78 - P.speedKt) * 30; // slow flight sinks: pitch 0 at 70 kt = -240 fpm, no endless float
  if (G.stalled) { vs -= 1050; P.pitch = lerp(P.pitch, -0.4, dt * 2.2); if (Math.random() < dt * 2) sfx.alarm(); }
  // Thermal columns hug the sunlit (right) wall and the smoke front.
  const thermalZone = clamp((Math.abs(P.x) - 120) / 130, 0, 1) * (P.x > 0 ? 1 : 0.45);
  const thermalLift = G.front.thermalFtMin * thermalZone * (P.airborne ? 1 : 0);
  vs += thermalLift;
  // Ground-effect flare: the last 55 ft cushion a firm arrival (a full dive still crashes).
  if (P.airborne && P.yFt < 55 && vs < -320) vs = -320 - (-320 - vs) * 0.35;
  if (thermalLift > 160 && P.airborne) {
    counter('thermalFt', thermalLift / 60 * dt);
    if (Math.random() < dt * 1.6) addFloater('THERMAL LIFT', '#ffe9a8', 26, VIEW_W / 2 + 260, 430);
  }
  P.vsFpm = lerp(P.vsFpm, vs, 1 - Math.pow(0.05, dt));

  // --- lateral: bank turn + crosswind push + gust turbulence ---
  const gust = Math.sin(G.time * 2.7) * Math.cos(G.time * 1.9) * G.front.gust;
  P.vx = P.bank * P.speedKt * 0.30 + G.front.windKt * 0.42 + gust * 9;
  P.heading = 90 + P.bank * 26 + gust * 4;
  P.x += P.vx * dt;
  P.z += P.speedKt * 0.514 * dt;
  if (P.airborne) P.yFt += P.vsFpm / 60 * dt;

  // Dust devils wrench the aircraft and chew the wing.
  if ((G.front.id === 'devil' || G.front.id === 'smoke') && P.airborne) {
    for (let i = 0; i < 4; i++) {
      const z = Math.floor((P.z + 700 + i * 950) / 950) * 950 + ((i * 43) % 300);
      const x = ((Math.floor(z / 950) * 7 + i) % 5 - 2) * 78;
      if (Math.abs(P.z - z) < 55 && Math.abs(P.x - x) < 48 && P.yFt < 950) {
        P.bank += (Math.random() - 0.5) * dt * 5.5;
        addTrauma(dt * 1.7);
        if (Math.random() < dt * 0.55) damageSurface('wing', 0.05, 'dust devil strike');
      }
    }
  }
  // Bird strike: rare, telegraphed by the radio a moment before.
  G.birdTimer -= dt;
  if (G.birdTimer < 3 && G.birdTimer + dt >= 3 && P.airborne) radio('Tower: birds lifting off the river ahead!');
  if (G.birdTimer <= 0) {
    G.birdTimer = 34 + Math.random() * 30;
    if (P.airborne && Math.random() < 0.4) {
      spawnParticles(P.x, P.yFt, P.z + 30, '#e8e2d4', 26, 9, 2.6, 1.1, 16);
      damageSurface(Math.random() < 0.5 ? 'wing' : 'tail', 0.09, 'bird strike');
      sfx.thud();
    }
  }

  // Canyon walls: scrape, don't pass through.
  const wallFt = terrainHeightFt(P.x, P.z);
  if (P.airborne && P.yFt < wallFt - 30 && Math.abs(P.x) > 238) {
    P.x = Math.sign(P.x) * 238;
    if (Math.random() < dt * 3) damageSurface('wing', 0.07, 'wall scrape');
    spawnParticles(P.x, P.yFt, P.z + 16, '#ffb060', 8, 8, 2.4, 0.6, 18);
    sfx.scrape();
  }
  P.x = clamp(P.x, -292, 292);
  P.yFt = Math.min(P.yFt, 4600);
  career.counters.maxAlt = Math.max(career.counters.maxAlt || 0, Math.round(P.yFt));
  career.counters.maxSpeed = Math.max(career.counters.maxSpeed || 0, Math.round(P.speedKt));

  // --- takeoff ---
  if (!P.airborne) {
    P.yFt = 0; P.vsFpm = 0;
    if (P.speedKt > 57 && (pitchInput > 0.15 || P.speedKt > 86)) {
      P.airborne = true; P.yFt = 6; P.vsFpm = 420;
      radio('Airborne. Gear up with G when ready.');
      spawnParticles(P.x, 8, P.z - 10, '#e8c898', 30, 10, 3.4, 1.1, 8);
      addFloater('AIRBORNE', '#c8f4e8', 34);
    }
  }

  // --- river scoop: low, over the teal water, at skim speed ---
  const overRiver = Math.abs(P.x - riverCenterX(P.z)) < 44;
  // Scoop interlock: gear up and past the home strip, so the takeoff climb
  // over the river cannot fill (or waste) the tank before the sortie starts.
  const skimBand = P.airborne && overRiver && P.yFt > 4 && P.yFt < 78 && P.speedKt > 60 && P.speedKt < 138 && P.z > 420;
  const canScoop = skimBand && P.gear < 0.5 && G.tankL < G.tankMax;
  G.scoopHintTimer -= dt;
  const scoopAhead = currentObjective() && currentObjective().kind === 'scoop';
  if (P.gear >= 0.5 && G.scoopHintTimer <= 0 && (skimBand || (scoopAhead && P.airborne && P.yFt < 170 && P.z > 420))) {
    G.scoopHintTimer = 6;
    addFloater('GEAR UP TO SCOOP (G)', '#7df0ff', 30);
    radio('Scoop arm is blocked by the gear — gear up, then skim.');
  }
  // A tank filled before the scoop objective came up still counts on the skim.
  const scoopObj = currentObjective();
  if (scoopObj && scoopObj.kind === 'scoop' && skimBand && P.gear < 0.5 && G.tankL >= G.tankMax * 0.92) {
    counter('scoops');
    completeObjective(scoopObj, 300, 'TANK FULL');
  }
  G.scooping = canScoop;
  if (canScoop) {
    G.tankL = Math.min(G.tankMax, G.tankL + stats.scoopRate * dt);
    addTrauma(dt * 0.55);
    if (P.yFt < 30) counter('lowScoop', 0), career.counters.lowScoop = 1;
    for (let i = 0; i < 3; i++) {
      G.particles.push({
        x: P.x + (Math.random() - 0.5) * 9, yFt: 6, z: P.z - 8 - Math.random() * 22,
        vx: (Math.random() - 0.5) * 8, vyFt: 90 + Math.random() * 130, vz: -P.speedKt * 0.24,
        gravityFt: 32.2, life: 0.85, maxLife: 0.85, color: '#bdeef8', size: 3.2, screen: false,
      });
    }
    if (Math.random() < dt * 2.2) sfx.splash();
    const obj = currentObjective();
    if (obj && obj.kind === 'scoop' && G.tankL >= G.tankMax * 0.92) {
      counter('scoops');
      completeObjective(obj, 300, 'TANK FULL');
    }
  }

  // --- ground contact: landing, river skim bounce, or crash ---
  if (P.airborne && P.yFt <= 0) {
    P.yFt = 0;
    const strip = G.strips.find(s => Math.abs(P.z - s.z) < 395 && Math.abs(P.x - s.x) < 27);
    const sink = P.vsFpm;
    if (!strip && overRiver && P.speedKt > 62 && sink > -520) {
      // Pontoon skim bounce — only away from a strip: strips near the river
      // must still accept a gear-down touchdown instead of bouncing forever.
      P.yFt = 14; P.vsFpm = 260;
      spawnParticles(P.x, 8, P.z, '#bdeef8', 46, 15, 3.6, 1.0, 20);
      sfx.splash(); addTrauma(0.22);
      addFloater('PONTOON SKIM!', '#7df0ff', 34);
      if (sink < -330) damageSurface('gear', 0.10, 'hard skim');
    } else if (strip && P.gear > 0.5 && sink > -780 && P.speedKt < 132 && Math.abs(P.bank) < 0.42) {
      P.airborne = false;
      const info = gradeLanding(sink, P.x - strip.x, P.speedKt, strip);
      spawnParticles(P.x, 6, P.z, '#e8c898', 40, 11, 3.6, 1.2, 10);
      sfx.thud(); addTrauma(clamp(Math.abs(sink) / 2600, 0.08, 0.4));
      if (sink < -520) damageSurface('gear', 0.16 / stats.gearStrength, 'heavy touchdown');
      if (P.speedKt < 62) career.counters.slowLanding = 1;
      const obj = currentObjective();
      if (obj && obj.kind === 'land' && (strip.destination || strip.alternate)) {
        if (strip.alternate) { G.diverted = true; radio('Diverted to Dry Wash. Wise.'); }
        obj.done = true; G.objectivesDone++;
        finishSortie(info, strip);
        return;
      }
      addFloater(`TOUCHDOWN — GRADE ${info.grade}`, '#c8f4e8', 38);
      radio(`Down at ${strip.name}, grade ${info.grade}. Throttle up to fly again.`);
      counter('landings');
    } else {
      const why = !strip ? 'You put her into the canyon floor.'
        : P.gear <= 0.5 ? 'Gear-up landing tore the belly out.'
        : sink <= -780 ? 'You drove her into the strip.'
        : P.speedKt >= 132 ? 'Too fast — you ran out of strip and canyon.'
        : 'A wingtip caught and cartwheeled her.';
      gameOver(why);
      return;
    }
  }

  // --- objective progression ---
  const obj = currentObjective();
  if (obj && P.airborne) {
    const dz = obj.z - P.z;
    if (obj.kind === 'ring' && dz <= 0 && dz > -140) {
      const lateral = Math.abs(P.x - obj.x), vertical = Math.abs(P.yFt - obj.altFt);
      if (lateral < 38 && vertical < 215) {
        const centreBonus = Math.round(clamp(190 - lateral * 2.4 - vertical * 0.35, 0, 190));
        counter('rings');
        sfx.ring(); hitStop(0.045); screenFlash('255,210,90', 0.35);
        spawnParticles(obj.x, obj.altFt, obj.z, '#ffd24d', 46, 15, 3.2, 1.1, 4);
        completeObjective(obj, 300 + centreBonus, centreBonus > 130 ? 'DEAD CENTRE' : 'RING');
      } else if (dz < -60) missObjective(obj);
    } else if (obj.kind === 'deliver' && dz <= 0 && dz > -160) {
      if (Math.abs(P.x - obj.x) < 62 && P.yFt < 480) {
        counter('deliveries');
        spawnParticles(obj.x, 60, obj.z, '#2ee6c8', 44, 12, 3.2, 1.2, 18);
        completeObjective(obj, 340, 'DELIVERED');
      } else if (dz < -80) missObjective(obj);
    } else if (obj.kind === 'photo' && dz <= 0 && dz > -160) {
      if (Math.abs(P.x - obj.x) < 95 && Math.abs(P.yFt - obj.altFt) < 330) {
        counter('photos');
        screenFlash('255,255,255', 0.85); sfx.click();
        completeObjective(obj, 320, 'PHOTOGRAPH');
      } else if (dz < -80) missObjective(obj);
    } else if (obj.kind === 'scoop' && dz < -620) {
      missObjective(obj);
    } else if (obj.kind === 'drop' && dz < -680) {
      missObjective(obj);
    } else if (obj.kind === 'land' && dz < -980 && !G.diverted) {
      // Flew past the destination: the alternate becomes the target.
      G.diverted = true;
      radio('Past the strip! Dry Wash Alternate is your field now.');
      addFloater('DIVERT TO DRY WASH', '#ffb347', 36);
    }
  }
  if (P.z > G.courseLength + 2400 && G.mode === 'flight') {
    gameOver('You flew out of the canyon with the contract undone.');
    return;
  }

  // --- smoke front closes the home/destination field mid-sortie ---
  if (G.front.closesField && !G.closureAnnounced && P.z > G.courseLength * 0.52) {
    G.closureAnnounced = true; G.stripClosed = true;
    radio('Tower: smoke has closed the destination strip. Press V to divert, or push through.');
    addFloater('STRIP CLOSED — V TO DIVERT', '#ff8a5a', 36);
    sfx.alarm();
  }

  // --- pending water drops resolve on impact ---
  for (let i = G.drops.length - 1; i >= 0; i--) {
    G.drops[i].timer -= dt;
    if (G.drops[i].timer <= 0) { resolveDrop(G.drops[i]); G.drops.splice(i, 1); }
  }
  // Fire smoke particles for visible fires.
  for (const o of G.objectives) {
    if (o.kind === 'drop' && !o.done && o.z - P.z > -100 && o.z - P.z < 2600 && Math.random() < dt * 22) {
      G.particles.push({
        x: o.x + (Math.random() - 0.5) * 34, yFt: 70 + Math.random() * 60, z: o.z + (Math.random() - 0.5) * 30,
        vx: G.front.windKt * 0.5, vyFt: 150 + Math.random() * 110, vz: 0,
        gravityFt: -6, life: 2.6, maxLife: 2.6, color: 'rgba(70,58,60,0.55)', size: 7 + Math.random() * 7, screen: false,
      });
    }
  }
  // Exhaust puffs + wingtip vortices at high bank.
  if (P.throttle > 0.25 && Math.random() < dt * 26) {
    G.particles.push({
      x: P.x + (Math.random() - 0.5) * 3, yFt: P.yFt - 4, z: P.z - 16,
      vx: 0, vyFt: 22, vz: -P.speedKt * 0.3, gravityFt: -3, life: 0.8, maxLife: 0.8,
      color: 'rgba(230,225,215,0.5)', size: 2.2, screen: false,
    });
  }
  // Flight recorder sample (2 Hz) for the debrief graph.
  if (Math.floor(G.sortieTime * 2) !== Math.floor((G.sortieTime - dt) * 2)) {
    G.recorder.push({ t: G.sortieTime, alt: Math.round(P.yFt), spd: Math.round(P.speedKt), hdg: Math.round(P.heading) });
    if (G.recorder.length > 900) G.recorder.shift();
  }
  // Low-fuel alarm cadence.
  G.alarmTimer -= dt;
  if (G.fuelL / Math.max(1, G.fuelMax) < 0.15 && P.airborne && G.alarmTimer <= 0) {
    G.alarmTimer = 4.5; sfx.alarm(); radio('Low fuel. The planner remembers this.');
  }
  setEngineSound(P.throttle * (G.fuelL > 0 ? 1 : 0), P.airborne);
  setWindSound(P.speedKt, P.airborne);
}

// Attract-mode cruise behind title/board.
function stepAttract(dt) {
  const P = G.plane;
  P.z += P.speedKt * 0.514 * dt;
  P.x = Math.sin(G.time * 0.24) * 62;
  P.bank = Math.cos(G.time * 0.24) * 0.30;
  P.yFt = 820 + Math.sin(G.time * 0.4) * 65;
  P.pitch = Math.cos(G.time * 0.4) * 0.07;
  P.vsFpm = Math.cos(G.time * 0.4) * 320;
  P.heading = 90 + P.bank * 24;
  if (P.z > 3300) { setupAttract(); }
}

// ------------------------------------------------------------ particle update
function updateParticles(dt) {
  for (let i = G.particles.length - 1; i >= 0; i--) {
    const pt = G.particles[i];
    pt.life -= dt;
    if (pt.life <= 0) { G.particles.splice(i, 1); continue; }
    if (pt.screen) {
      pt.sx += pt.vx * dt; pt.sy += pt.vy * dt; pt.vy += 330 * dt;
    } else {
      pt.vyFt -= (pt.gravityFt || 0) * dt;
      pt.x += pt.vx * dt; pt.yFt += pt.vyFt * dt; pt.z += pt.vz * dt;
      if (pt.yFt < 2) pt.yFt = 2;
    }
  }
  for (let i = G.floaters.length - 1; i >= 0; i--) {
    const f = G.floaters[i];
    f.life -= dt; f.sy -= 44 * dt;
    if (f.life <= 0) G.floaters.splice(i, 1);
  }
  G.trauma = Math.max(0, G.trauma - dt * 1.55); // shake decay
  G.flash = Math.max(0, G.flash - dt * 2.6);
}

// ------------------------------------------------------------------ overlays
const OVERLAYS = ['title', 'board', 'pause', 'help', 'debrief', 'gameover'];
function showOverlay(name) {
  for (const id of OVERLAYS) {
    const el = document.getElementById('overlay-' + id);
    if (el) el.classList.toggle('visible', id === name);
  }
}
function showDebrief(gradeInfo, pay, campaignWon) {
  const sortie = SORTIES[G.sortieIndex];
  document.getElementById('debrief-title').textContent = campaignWon ? '★ CAMPAIGN COMPLETE — REDWALL CROWNED ★' : `${sortie.name} — Complete`;
  document.getElementById('debrief-grade').textContent = gradeInfo.grade;
  document.getElementById('debrief-lines').innerHTML =
    `Objectives <b>${G.objectivesDone}/${G.objectives.length}</b> · Score <b>${G.score}</b> · Pay <b>+${pay} cr</b><br>` +
    `Fuel left <b>${Math.round(G.fuelL)} L</b> · Time <b>${Math.floor(G.sortieTime / 60)}:${String(Math.floor(G.sortieTime % 60)).padStart(2, '0')}</b> · ` +
    `Damage wing ${Math.round(G.damage.wing * 100)}% / engine ${Math.round(G.damage.engine * 100)}% / tail ${Math.round(G.damage.tail * 100)}% / gear ${Math.round(G.damage.gear * 100)}%`;
  document.getElementById('debrief-next').style.display = G.sortieIndex + 1 < SORTIES.length ? '' : 'none';
  showOverlay('debrief');
  drawRecorderGraph();
}
function drawRecorderGraph() {
  const canvas = document.getElementById('recorder-graph');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = '#10161c'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,179,71,0.35)'; ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, h * i / 4); ctx.lineTo(w, h * i / 4); ctx.stroke(); }
  const rec = G.recorder;
  if (rec.length < 2) return;
  const maxAlt = Math.max(600, ...rec.map(r => r.alt));
  const plot = (get, max, color) => {
    ctx.beginPath();
    rec.forEach((r, i) => {
      const x = i / (rec.length - 1) * (w - 16) + 8;
      const y = h - 12 - (get(r) / max) * (h - 30);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
  };
  plot(r => r.alt, maxAlt, '#ffd24d');
  plot(r => r.spd, 200, '#7df0ff');
  ctx.fillStyle = '#ffe9b8'; ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText('FLIGHT RECORDER — altitude (gold) · speed (teal)', 10, 17);
}

// ---------------------------------------------------------------- board UI
function el(html) { const d = document.createElement('div'); d.innerHTML = html; return d; }
function updateBoard() {
  const totals = campaignTotals();
  document.getElementById('board-credits').textContent =
    `${career.credits} cr · ${career.completed.length}/${totals.sorties} sorties · ${career.feats.length}/${totals.feats} feats · best ${career.bestScore}`;
  document.querySelectorAll('.board-tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.tab === G.boardTab);
  });
  const body = document.getElementById('board-body');
  body.innerHTML = '';
  if (G.boardTab === 'sorties') body.appendChild(sortiesPanel());
  else if (G.boardTab === 'aircraft') body.appendChild(aircraftPanel());
  else if (G.boardTab === 'refits') body.appendChild(refitsPanel());
  else if (G.boardTab === 'feats') body.appendChild(featsPanel());
  else body.appendChild(logPanel());
}

function sortiesPanel() {
  const wrap = el('');
  const list = el('<div class="card-grid sortie-grid"></div>').firstChild;
  SORTIES.forEach((sortie, i) => {
    const front = WEATHER_FRONTS.find(f => f.id === sortie.front);
    const locked = i > career.unlockedSortie;
    const done = career.completed.includes(i);
    const card = el(`<button class="card sortie-card ${i === G.selectedSortie ? 'selected' : ''}" data-action="select-sortie" data-index="${i}" ${locked ? 'disabled' : ''}>
      <span class="card-title">${i + 1}. ${sortie.name} ${done ? '✓' : locked ? '🔒' : ''}</span>
      <span class="card-sub">${front.name} · ${sortie.objectives.length} objectives · ${sortie.pay} cr</span>
      <span class="card-sub">${sortie.objectives.map(o => o.kind).join(' → ')}</span>
    </button>`).firstChild;
    list.appendChild(card);
  });
  wrap.appendChild(list);
  const sortie = SORTIES[G.selectedSortie];
  const front = WEATHER_FRONTS.find(f => f.id === sortie.front);
  const plan = fuelPlan(G.selectedSortie);
  const stats = effectiveStats();
  const detail = el(`<div class="detail-panel">
    <h3>${sortie.name} — ${front.name}</h3>
    <p>${sortie.brief}</p>
    <p class="objectives-line">${sortie.objectives.map((o, i) => `${i + 1}. ${o.label}`).join(' &nbsp;·&nbsp; ')}</p>
    <div class="planner ${plan.ok ? 'planner-ok' : plan.tight ? 'planner-tight' : 'planner-bad'}">
      <b>FUEL PLANNER</b> — route ${plan.routeKm} km · est. burn ${plan.burnL} L · tank ${stats.fuelMax} L ·
      load ${plan.loadL} L · reserve ${plan.reserveL} L ${plan.ok ? '✓ comfortable' : plan.tight ? '⚠ tight — fly gentle' : '✗ NOT ENOUGH — load more fuel'}
      <span class="fuel-load-row">Load:
        ${[50, 75, 100].map(pct => `<button class="chip-btn ${career.fuelLoadPct === pct ? 'active' : ''}" data-action="fuel-load" data-pct="${pct}">${pct}%</button>`).join('')}
        <span class="card-sub">(lighter = nimbler, emptier = stranded)</span>
      </span>
    </div>
    <p class="card-sub">Aircraft: <b>${stats.aircraft.name}</b> · water ${stats.tankMax} L · drop radius ${stats.dropRadius} m · damage carries over — repair in the hangar tab.</p>
    <button class="big-btn" data-action="launch">▶ LAUNCH SORTIE ${G.selectedSortie + 1}</button>
  </div>`);
  wrap.appendChild(detail);
  return wrap;
}

function aircraftPanel() {
  const wrap = el('<div class="card-grid"></div>');
  const grid = wrap.firstChild;
  AIRCRAFT.forEach(ac => {
    const owned = career.ownedAircraft.includes(ac.id);
    const selected = career.selectedAircraft === ac.id;
    const unlockable = career.unlockedSortie >= ac.unlockSortie;
    const card = el(`<div class="card ${selected ? 'selected' : ''}">
      <span class="card-title"><span class="paint-dot" style="background:${ac.accent}"></span>${ac.name}</span>
      <span class="card-sub">${ac.role}</span>
      <span class="card-sub">Speed ${ac.speedKt} kt · water ${ac.tankL} L · fuel ${ac.fuelL} L</span>
      <span class="card-sub">Armor ${ac.armor.toFixed(2)} · handling ${ac.handling.toFixed(2)} · scoop ${ac.scoopRate} L/s</span>
      ${owned
        ? `<button class="chip-btn ${selected ? 'active' : ''}" data-action="select-aircraft" data-id="${ac.id}">${selected ? '✓ FLYING THIS' : 'FLY THIS'}</button>`
        : `<button class="chip-btn" data-action="buy-aircraft" data-id="${ac.id}" ${!unlockable || career.credits < ac.price ? 'disabled' : ''}>
             ${unlockable ? `BUY — ${ac.price} cr` : `Unlocks at sortie ${ac.unlockSortie + 1}`}</button>`}
    </div>`).firstChild;
    grid.appendChild(card);
  });
  const repairCost = Math.round((G.damage.wing + G.damage.engine + G.damage.tail + G.damage.gear) * 380);
  const hangar = el(`<div class="detail-panel">
    <h3>Turnaround repairs</h3>
    <p>Wing ${Math.round(G.damage.wing * 100)}% · engine ${Math.round(G.damage.engine * 100)}% · tail ${Math.round(G.damage.tail * 100)}% · gear ${Math.round(G.damage.gear * 100)}%</p>
    <button class="big-btn" data-action="repair" ${repairCost === 0 ? 'disabled' : ''}>
      ${repairCost === 0 ? 'AIRFRAME SOUND' : career.credits >= repairCost ? `REPAIR ALL — ${repairCost} cr` : `REPAIR ON CREDIT — ${repairCost} cr`}</button>
  </div>`);
  wrap.appendChild(hangar);
  return wrap;
}

function refitsPanel() {
  const wrap = el('');
  const stats = effectiveStats();
  wrap.appendChild(el(`<p class="panel-note">${career.ownedRefits.length}/${REFITS.length} refits fitted · effective: speed ${Math.round(stats.maxSpeedKt)} kt, water ${stats.tankMax} L, fuel ${stats.fuelMax} L, armor ${stats.armor.toFixed(2)}, handling ${stats.handling.toFixed(2)}, scoop ${stats.scoopRate} L/s, drop radius ${stats.dropRadius} m.</p>`));
  const grid = el('<div class="card-grid refit-grid"></div>').firstChild;
  const statLabel = { power: 'engine power', tank: 'water tank L', fuel: 'fuel L', armor: 'armor', handling: 'handling', scoop: 'scoop L/s', dropRadius: 'drop radius m', gear: 'gear strength', drag: 'drag cut' };
  REFITS.forEach(refit => {
    const owned = career.ownedRefits.includes(refit.id);
    const card = el(`<div class="card ${owned ? 'selected' : ''}">
      <span class="card-title">${refit.name}</span>
      <span class="card-sub">+${refit.amount} ${statLabel[refit.stat]}</span>
      ${owned ? '<span class="chip-btn active">✓ FITTED</span>'
        : `<button class="chip-btn" data-action="buy-refit" data-id="${refit.id}" ${career.credits < refit.price ? 'disabled' : ''}>${refit.price} cr</button>`}
    </div>`).firstChild;
    grid.appendChild(card);
  });
  wrap.appendChild(grid);
  return wrap;
}

function featsPanel() {
  const grid = el('<div class="card-grid refit-grid"></div>');
  FEATS.forEach(feat => {
    const got = career.feats.includes(feat.id);
    grid.firstChild.appendChild(el(`<div class="card ${got ? 'selected' : 'locked-card'}">
      <span class="card-title">${got ? '★' : '☆'} ${feat.name}</span>
      <span class="card-sub">${feat.desc}</span>
    </div>`).firstChild);
  });
  return grid;
}

function logPanel() {
  const wrap = el('');
  const c = career.counters;
  wrap.appendChild(el(`<div class="detail-panel">
    <h3>Season log</h3>
    <p>Sorties ${c.sortiesDone || 0} · rings ${c.rings || 0} · scoops ${c.scoops || 0} · fires doused ${c.fires || 0} ·
    deliveries ${c.deliveries || 0} · photos ${c.photos || 0} · landings ${c.landings || 0} (S×${c.sLandings || 0}) ·
    max altitude ${c.maxAlt || 0} ft · max speed ${c.maxSpeed || 0} kt</p>
    ${career.log.length ? career.log.map(line => `<p class="log-line">• ${line}</p>`).join('') : '<p>No sorties flown yet. The canyon waits.</p>'}
    <button class="chip-btn danger" data-action="reset-career">Reset career</button>
  </div>`));
  return wrap;
}

// ------------------------------------------------------------------- actions
function handleAction(action, target) {
  ensureAudio(); sfx.click();
  if (action === 'start') { G.mode = 'board'; G.boardTab = 'sorties'; showOverlay('board'); updateBoard(); }
  else if (action === 'quick-launch') startSortie(Math.min(career.unlockedSortie, SORTIES.length - 1));
  else if (action === 'help') { G.returnMode = G.mode; G.mode = 'help'; showOverlay('help'); }
  else if (action === 'close-help') { G.mode = G.returnMode === 'flight' ? 'pause' : 'title'; showOverlay(G.mode === 'pause' ? 'pause' : 'title'); }
  else if (action === 'board') { G.mode = 'board'; showOverlay('board'); updateBoard(); }
  else if (action === 'tab') { G.boardTab = target.dataset.tab; updateBoard(); }
  else if (action === 'select-sortie') { G.selectedSortie = Number(target.dataset.index); updateBoard(); }
  else if (action === 'fuel-load') { career.fuelLoadPct = Number(target.dataset.pct); saveCareer(); updateBoard(); }
  else if (action === 'launch') startSortie(G.selectedSortie);
  else if (action === 'select-aircraft') { career.selectedAircraft = target.dataset.id; saveCareer(); setupAttract(); updateBoard(); }
  else if (action === 'buy-aircraft') {
    const ac = AIRCRAFT.find(a => a.id === target.dataset.id);
    if (ac && career.credits >= ac.price) {
      career.credits -= ac.price; G.credits = career.credits;
      career.ownedAircraft.push(ac.id); career.selectedAircraft = ac.id;
      sfx.buy(); saveCareer(); checkFeats(); setupAttract(); updateBoard();
    }
  } else if (action === 'buy-refit') {
    const refit = REFITS.find(r => r.id === target.dataset.id);
    if (refit && career.credits >= refit.price && !career.ownedRefits.includes(refit.id)) {
      career.credits -= refit.price; G.credits = career.credits;
      career.ownedRefits.push(refit.id);
      sfx.buy(); saveCareer(); checkFeats(); updateBoard();
    }
  } else if (action === 'repair') {
    const cost = Math.round((G.damage.wing + G.damage.engine + G.damage.tail + G.damage.gear) * 380);
    if (cost > 0) { // hangar credit: a broke pilot is never softlocked by damage
      career.credits = Math.max(0, career.credits - cost); G.credits = career.credits;
      G.damage = { wing: 0, engine: 0, tail: 0, gear: 0 };
      career.damage = { ...G.damage };
      sfx.buy(); saveCareer(); updateBoard();
    }
  } else if (action === 'reset-career') {
    Object.assign(career, defaultCareer());
    G.credits = career.credits; G.damage = { wing: 0, engine: 0, tail: 0, gear: 0 };
    career.damage = { ...G.damage };
    saveCareer(); setupAttract(); updateBoard();
  } else if (action === 'resume') { G.mode = 'flight'; showOverlay(null); }
  else if (action === 'restart') startSortie(G.sortieIndex);
  else if (action === 'next-sortie') startSortie(Math.min(G.sortieIndex + 1, SORTIES.length - 1));
  else if (action === 'quit-board') { G.mode = 'board'; setupAttract(); showOverlay('board'); updateBoard(); }
  else if (action === 'mute') { G.muted = toggleMute(); target.textContent = G.muted ? '🔇 Sound off' : '🔊 Sound on'; }
}

// --------------------------------------------------------------------- input
function bindInput(canvas) {
  document.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (target && !target.disabled) handleAction(target.dataset.action, target);
  });
  window.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
    ensureAudio();
    if (event.repeat) { keys.add(event.code); return; }
    keys.add(event.code);
    if (event.code === 'Enter') {
      if (G.mode === 'title') handleAction('quick-launch', document.body);
      else if (G.mode === 'debrief') handleAction('next-sortie', document.body);
      else if (G.mode === 'gameover') handleAction('restart', document.body);
    }
    if (G.mode === 'flight') {
      if (event.code === 'Space') dropWater();
      if (event.code === 'KeyC') { G.view = G.view === 'chase' ? 'cockpit' : 'chase'; addFloater(G.view.toUpperCase() + ' VIEW', '#c8f4e8', 30); }
      if (event.code === 'KeyG') { G.plane.gear = G.plane.gear > 0.5 ? 0 : 1; radio(`Gear ${G.plane.gear ? 'down' : 'up'}.`); sfx.click(); }
      if (event.code === 'KeyF') { G.plane.flaps = !G.plane.flaps; radio(`Flaps ${G.plane.flaps ? 'down' : 'up'}.`); sfx.click(); }
      if (event.code === 'KeyV' && G.stripClosed && !G.diverted) {
        G.diverted = true; radio('Diverting to Dry Wash Alternate.');
        addFloater('DIVERTING — DRY WASH', '#7df0ff', 36);
      }
      if (event.code === 'KeyP' || event.code === 'Escape') { G.mode = 'pause'; showOverlay('pause'); }
      if (event.code === 'KeyH') handleAction('help', document.body);
      if (event.code === 'KeyR') startSortie(G.sortieIndex);
    } else if (G.mode === 'pause' && (event.code === 'KeyP' || event.code === 'Escape')) {
      G.mode = 'flight'; showOverlay(null);
    }
    if (event.code === 'KeyM') { ensureAudio(); G.muted = toggleMute(); }
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  // Mouse / touch steering: hold and drag, or move with button held.
  let pointerDown = false;
  const steerFromEvent = (event) => {
    const rect = canvas.getBoundingClientRect();
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    mouseSteer = { bank: clamp(nx * 1.5, -1, 1), pitch: clamp(-ny * 1.4, -1, 1) };
  };
  canvas.addEventListener('pointerdown', (event) => { ensureAudio(); pointerDown = true; steerFromEvent(event); });
  canvas.addEventListener('pointermove', (event) => { if (pointerDown) steerFromEvent(event); });
  const release = () => { pointerDown = false; mouseSteer = null; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointerleave', release);
  canvas.addEventListener('touchstart', (event) => { ensureAudio(); }, { passive: true });
  canvas.addEventListener('wheel', (event) => {
    if (G.mode === 'flight') {
      event.preventDefault();
      G.plane.throttle = clamp(G.plane.throttle - Math.sign(event.deltaY) * 0.07, 0, 1);
    }
  }, { passive: false });
}

// ------------------------------------------------------------------ main loop
function init() {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  canvas.width = VIEW_W; canvas.height = VIEW_H;
  const totals = campaignTotals();
  document.getElementById('title-stats').textContent =
    `${totals.sorties} sorties · ${totals.objectives} objectives · ${totals.fronts} weather fronts · ` +
    `${totals.aircraft} aircraft · ${totals.refits} refits · ${totals.feats} feats`;
  bindInput(canvas);
  const scene = params.get('scene');
  if (scene) setupScene(scene);
  else if (params.get('autostart')) startSortie(Number(params.get('autostart')) || 0);
  else { setupAttract(); G.mode = 'title'; showOverlay('title'); }
  updateBoard();
  let last = performance.now();
  const frame = (now) => {
    requestAnimationFrame(frame);
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (G.frozen) { drawScene(ctx, G); return; }
    if (G.hitStop > 0) { G.hitStop -= dt; if (G.hitStop <= 0) G.timeScale = 1; }
    const scaledDt = dt * G.timeScale;
    G.time += scaledDt;
    updateTweens(scaledDt);
    if (G.mode === 'flight') stepFlight(scaledDt);
    else if (G.mode === 'title' || G.mode === 'board') stepAttract(scaledDt);
    updateParticles(scaledDt);
    drawScene(ctx, G);
  };
  requestAnimationFrame(frame);
  // Test/automation hooks: real state, real functions (no mocked physics).
  window.__redwall = { G, career, startSortie, dropWater, campaignTotals, effectiveStats, fuelPlan, riverCenterX };
}

document.addEventListener('DOMContentLoaded', init);
