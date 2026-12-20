// ============================================================================
// REDWALL COURIER — render.js
// All canvas drawing: golden-hour canyon scene (sky, mesas, strata walls,
// teal river, runway, rings, fires), the aircraft in chase view, the lit
// cockpit, HUD, minimap, drop predictor and final-approach aids.
// Pure presentation: reads game state G, never mutates flight physics.
// ============================================================================

export const VIEW_W = 1280;
export const VIEW_H = 800;
const FT_TO_M = 0.3048;

// River centreline wanders down the canyon; scoop zones follow it.
export function riverCenterX(z) {
  return 85 * Math.sin(z / 1350) + 42 * Math.sin(z / 520 + 1.3);
}
// Mesa-top height (ft) at a lateral offset — walls rise past |x| > 235 m.
export function terrainHeightFt(x, z) {
  const ax = Math.abs(x);
  if (ax < 235) return 0;
  const rise = Math.min(1, (ax - 235) / 130);
  return rise * (820 + 160 * Math.sin(z / 900 + (x > 0 ? 2.1 : 0.4)));
}
// Deterministic hash for scenery placement (same seed = same canyon).
export function hash01(n) {
  let h = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return h - Math.floor(h);
}
export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
export function lerp(a, b, t) { return a + (b - a) * t; }

// Project a world point (x metres lateral, yFt altitude, z metres along
// course) to screen space. Returns null behind the camera.
export function project(G, x, yFt, z) {
  const dz = z - G.plane.z;
  if (dz < -30) return null;
  const scale = 840 / (Math.max(dz, -20) + 75);
  const horizonY = VIEW_H * 0.415 + G.plane.pitch * 90;
  return {
    x: VIEW_W / 2 + (x - G.plane.x) * scale - G.plane.bank * dz * 0.012,
    y: horizonY - (yFt - G.plane.yFt) * FT_TO_M * scale * 1.12,
    scale, dz,
  };
}

function poly(ctx, pts, fill) {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ---------------------------------------------------------------- sky & sun
function drawSky(ctx, G) {
  const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H * 0.62);
  sky.addColorStop(0, '#22355e'); sky.addColorStop(0.38, '#6a5a9e');
  sky.addColorStop(0.66, '#e8835a'); sky.addColorStop(0.88, '#ffb347');
  sky.addColorStop(1, '#ffd98a');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Low golden sun, right of the canyon mouth, with a big soft glow.
  const sunX = VIEW_W * 0.285 - G.plane.bank * 60, sunY = VIEW_H * 0.295 + G.plane.pitch * 60;
  const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 430);
  glow.addColorStop(0, 'rgba(255,236,170,0.95)'); glow.addColorStop(0.18, 'rgba(255,190,90,0.55)');
  glow.addColorStop(1, 'rgba(255,150,70,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, VIEW_W, VIEW_H * 0.75);
  ctx.beginPath(); ctx.arc(sunX, sunY, 44, 0, Math.PI * 2);
  ctx.fillStyle = '#fff3c4'; ctx.fill();
  ctx.beginPath(); ctx.arc(sunX, sunY, 54, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,220,150,0.8)'; ctx.lineWidth = 5; ctx.stroke();
  // Streaked evening clouds.
  ctx.fillStyle = 'rgba(255,205,170,0.5)';
  for (let i = 0; i < 9; i++) {
    const cx = ((hash01(i * 7 + G.seed) * 1600 - G.plane.z * 0.02 * (i % 3 + 1)) % 1600 + 1600) % 1600 - 160;
    const cy = 40 + hash01(i * 13) * 190, cw = 150 + hash01(i * 29) * 260;
    ctx.beginPath(); ctx.ellipse(cx, cy, cw, 10 + hash01(i * 3) * 12, 0, 0, Math.PI * 2); ctx.fill();
  }
}

// ------------------------------------------------------- distant mesa layers
function drawFarMesas(ctx, G) {
  const layers = [
    { base: 0.47, amp: 74, color: '#8a5570', par: 0.004, seed: 3 },
    { base: 0.50, amp: 96, color: '#a04a3c', par: 0.010, seed: 11 },
    { base: 0.535, amp: 118, color: '#b85a34', par: 0.02, seed: 23 },
  ];
  for (const L of layers) {
    ctx.beginPath(); ctx.moveTo(-20, VIEW_H * 0.62);
    const steps = 26;
    for (let i = 0; i <= steps; i++) {
      const sx = (i / steps) * (VIEW_W + 40) - 20;
      const n = hash01(L.seed + Math.floor(i / 3) + Math.floor(G.plane.z * L.par));
      const flat = Math.floor(i / 3) % 2 === 0; // flat-topped mesas
      const y = VIEW_H * L.base - (flat ? L.amp * (0.55 + n * 0.45) : L.amp * 0.18);
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(VIEW_W + 20, VIEW_H * 0.62); ctx.closePath();
    ctx.fillStyle = L.color; ctx.fill();
    // Sunlit rim along the mesa tops.
    ctx.strokeStyle = 'rgba(255,190,110,0.55)'; ctx.lineWidth = 3; ctx.stroke();
  }
}

// ---------------------------------------------- canyon floor, river, walls
// Horizontal rock strata, bottom (dark) to rim (sunlit). Left wall sits in
// evening shadow, right wall catches the sun — the contrast carries depth.
const STRATA_LIT = ['#8f3a2c', '#b34a2e', '#c95f36', '#d1703c', '#e08a4c'];
const STRATA_SHADE = ['#4c2438', '#63303c', '#7a3c3a', '#8f4a38', '#a45a3c'];
const FLOOR_TONES = ['#e0a05e', '#d89452', '#e8ac68', '#d18a4c'];

function drawCanyon(ctx, G) {
  // Perspective bands from far to near.
  const bands = [];
  let dz = 5200;
  while (dz > 26) { bands.push(dz); dz *= 0.82; }
  bands.push(18);
  for (let i = 0; i < bands.length - 1; i++) {
    const zFar = G.plane.z + bands[i], zNear = G.plane.z + bands[i + 1];
    const seg = Math.floor(zFar / 260);
    // Canyon floor.
    const f1 = project(G, -255, 0, zFar), f2 = project(G, 255, 0, zFar);
    const f3 = project(G, 255, 0, zNear), f4 = project(G, -255, 0, zNear);
    if (f1 && f2 && f3 && f4) poly(ctx, [f1, f2, f3, f4], FLOOR_TONES[Math.abs(seg) % FLOOR_TONES.length]);
    // Sandy banks, then the teal river ribbon on top.
    for (const [halfW, color] of [[52, '#e8b878'], [36, '#12808c'], [24, '#1ba3ae']]) {
      const r1 = project(G, riverCenterX(zFar) - halfW, 2, zFar), r2 = project(G, riverCenterX(zFar) + halfW, 2, zFar);
      const r3 = project(G, riverCenterX(zNear) + halfW, 2, zNear), r4 = project(G, riverCenterX(zNear) - halfW, 2, zNear);
      if (r1 && r2 && r3 && r4) poly(ctx, [r1, r2, r3, r4], color);
    }
    // River sun-glint streak.
    const g1 = project(G, riverCenterX(zFar) + 8, 3, zFar), g2 = project(G, riverCenterX(zNear) + 8, 3, zNear);
    if (g1 && g2 && seg % 2 === 0) {
      ctx.beginPath(); ctx.moveTo(g1.x, g1.y); ctx.lineTo(g2.x, g2.y);
      ctx.strokeStyle = 'rgba(255,230,160,0.75)'; ctx.lineWidth = Math.max(1, g2.scale * 2.4); ctx.stroke();
    }
    // Strata walls: stacked horizontal rock layers, left shadowed, right sunlit.
    for (const side of [-1, 1]) {
      const xIn = side * 248, xOut = side * 460;
      const tones = side > 0 ? STRATA_LIT : STRATA_SHADE;
      const hFar = terrainHeightFt(xOut, zFar), hNear = terrainHeightFt(xOut, zNear);
      const layers = tones.length;
      for (let layer = 0; layer < layers; layer++) {
        const f0 = layer / layers, f1 = (layer + 1) / layers;
        const q = [
          project(G, lerp(xIn, xOut, f0), hFar * f0, zFar),
          project(G, lerp(xIn, xOut, f0), hNear * f0, zNear),
          project(G, lerp(xIn, xOut, f1), hNear * f1, zNear),
          project(G, lerp(xIn, xOut, f1), hFar * f1, zFar),
        ];
        if (q.some(p => !p)) continue;
        poly(ctx, q, tones[layer]);
        // Bright ledge line on each layer boundary + shadow just beneath it.
        ctx.beginPath(); ctx.moveTo(q[3].x, q[3].y); ctx.lineTo(q[2].x, q[2].y);
        ctx.strokeStyle = side > 0 ? 'rgba(255,214,150,0.65)' : 'rgba(255,190,140,0.30)';
        ctx.lineWidth = Math.max(1, q[2].scale * 1.7); ctx.stroke();
      }
    }
  }
}

// ------------------------------------------------------------ ground props
function drawProps(ctx, G) {
  const segLen = 150;
  const first = Math.floor((G.plane.z + 40) / segLen), last = Math.floor((G.plane.z + 2600) / segLen);
  for (let s = last; s >= first; s--) {
    for (let k = 0; k < 3; k++) {
      const h = hash01(s * 31 + k * 17 + G.seed);
      const z = s * segLen + h * segLen;
      let x = (hash01(s * 7 + k * 41) * 2 - 1) * 225;
      if (Math.abs(x - riverCenterX(z)) < 58) x += x > riverCenterX(z) ? 85 : -85;
      const p = project(G, x, 0, z);
      if (!p || p.y > VIEW_H + 40) continue;
      const u = Math.max(1.2, p.scale); // px per metre
      const kind = Math.floor(h * 4);
      if (kind === 0) { // saguaro cactus
        ctx.strokeStyle = '#2e6b3e'; ctx.lineCap = 'round';
        ctx.lineWidth = u * 1.5;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - u * 7); ctx.stroke();
        ctx.lineWidth = u * 1.0;
        ctx.beginPath(); ctx.moveTo(p.x, p.y - u * 4); ctx.lineTo(p.x - u * 2, p.y - u * 4); ctx.lineTo(p.x - u * 2, p.y - u * 6); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(p.x, p.y - u * 5); ctx.lineTo(p.x + u * 2, p.y - u * 5); ctx.lineTo(p.x + u * 2, p.y - u * 7.4); ctx.stroke();
      } else if (kind === 1) { // boulder
        poly(ctx, [
          { x: p.x - u * 3, y: p.y }, { x: p.x - u * 1.4, y: p.y - u * 2.6 },
          { x: p.x + u * 1.6, y: p.y - u * 3.2 }, { x: p.x + u * 3.2, y: p.y },
        ], '#8c4a34');
        poly(ctx, [{ x: p.x - u * 1.4, y: p.y - u * 2.6 }, { x: p.x + u * 1.6, y: p.y - u * 3.2 }, { x: p.x + u * 0.4, y: p.y - u * 1.2 }], '#c47a4e');
      } else if (kind === 2) { // scrub bush
        ctx.fillStyle = '#5a7038';
        for (let b = 0; b < 4; b++) {
          ctx.beginPath();
          ctx.arc(p.x + (hash01(s + b) - 0.5) * u * 4, p.y - u * (0.8 + hash01(s * 3 + b)), u * 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else { // dead juniper
        ctx.strokeStyle = '#5a3a28'; ctx.lineWidth = Math.max(1, u * 0.55); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + u * 0.6, p.y - u * 5); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(p.x + u * 0.4, p.y - u * 3.4); ctx.lineTo(p.x - u * 2.2, p.y - u * 5.4); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(p.x + u * 0.55, p.y - u * 4.4); ctx.lineTo(p.x + u * 2.6, p.y - u * 6); ctx.stroke();
      }
    }
  }
}

// ------------------------------------------------------------------ runway
function drawRunway(ctx, G, strip) {
  const z0 = strip.z - 380, z1 = strip.z + 380, halfW = 19;
  const c = [project(G, strip.x - halfW, 1, z1), project(G, strip.x + halfW, 1, z1),
             project(G, strip.x + halfW, 1, z0), project(G, strip.x - halfW, 1, z0)];
  if (c.some(p => !p)) return;
  poly(ctx, c, G.stripClosed ? '#6e5546' : '#4a423e');
  // Threshold stripes + centreline dashes + edge lights.
  for (let i = 0; i < 8; i++) {
    const z = z0 + 30 + i * 92;
    const a = project(G, strip.x - 2.2, 2, z), b = project(G, strip.x + 2.2, 2, z + 42);
    if (a && b) { ctx.fillStyle = '#f5eedd'; ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(2, Math.abs(b.x - a.x)), Math.max(2, Math.abs(b.y - a.y))); }
  }
  for (let i = 0; i <= 10; i++) {
    const z = z0 + i * 76;
    for (const side of [-1, 1]) {
      const p = project(G, strip.x + side * (halfW + 3), 4, z);
      if (!p) continue;
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.scale * 1.1, 1.5, 6), 0, Math.PI * 2);
      ctx.fillStyle = G.stripClosed ? '#ff4444' : '#ffc44d'; ctx.fill();
    }
  }
  // Windsock + strip name board.
  const wp = project(G, strip.x + halfW + 16, 0, z0 + 60);
  if (wp) {
    const u = Math.max(1.4, wp.scale);
    ctx.strokeStyle = '#e8e0d0'; ctx.lineWidth = Math.max(1.5, u * 0.5);
    ctx.beginPath(); ctx.moveTo(wp.x, wp.y); ctx.lineTo(wp.x, wp.y - u * 9); ctx.stroke();
    const windDir = G.front.windKt > 6 ? 1 : 0.4;
    poly(ctx, [{ x: wp.x, y: wp.y - u * 9 }, { x: wp.x + u * 7 * windDir, y: wp.y - u * 8.2 }, { x: wp.x, y: wp.y - u * 7.4 }], '#ff7a2a');
  }
  const labelP = project(G, strip.x, 60, strip.z);
  const landActive = G.objectives[G.objIndex] && G.objectives[G.objIndex].kind === 'land';
  if (labelP && labelP.dz > 60 && (landActive ? labelP.dz < 2600 : labelP.dz < 1150)) {
    ctx.font = `800 ${clamp(labelP.scale * 13, 15, 34)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(20,12,8,0.55)';
    const tw = ctx.measureText(strip.name.toUpperCase()).width;
    roundRect(ctx, labelP.x - tw / 2 - 12, labelP.y - 30, tw + 24, 40, 9); ctx.fill();
    ctx.fillStyle = G.stripClosed ? '#ff8a7a' : '#ffe9b8';
    ctx.fillText(strip.name.toUpperCase() + (G.stripClosed ? ' · CLOSED' : ''), labelP.x, labelP.y);
  }
}

// --------------------------------------------------------------- objectives
function drawRing(ctx, G, obj, active) {
  const p = project(G, obj.x, obj.altFt, obj.z);
  if (!p || p.dz > 4200) return;
  const pulse = 1 + Math.sin(G.time * 3.2) * 0.035;
  const r = clamp(31 * p.scale * pulse, 7, 340);
  // Beacon pillar so the ring reads from far away.
  const base = project(G, obj.x, 0, obj.z);
  if (base) {
    const grad = ctx.createLinearGradient(0, p.y, 0, base.y);
    grad.addColorStop(0, 'rgba(255,210,90,0.34)'); grad.addColorStop(1, 'rgba(255,210,90,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(p.x - r * 0.16, p.y, r * 0.32, Math.max(0, base.y - p.y));
  }
  ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * 0.94, 0, 0, Math.PI * 2);
  ctx.fillStyle = active ? 'rgba(40,220,210,0.16)' : 'rgba(200,200,200,0.08)'; ctx.fill();
  if (active) { // cyan halo: the one hue the canyon does not own
    ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 1.13, r * 1.06, 0, 0, Math.PI * 2);
    ctx.lineWidth = clamp(r * 0.07, 2, 12); ctx.strokeStyle = 'rgba(46,230,200,0.85)'; ctx.stroke();
  }
  ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * 0.94, 0, 0, Math.PI * 2);
  ctx.lineWidth = clamp(r * 0.24, 4, 42); ctx.strokeStyle = 'rgba(34,16,8,0.88)'; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * 0.94, 0, 0, Math.PI * 2);
  ctx.lineWidth = clamp(r * 0.15, 3, 30);
  ctx.strokeStyle = active ? '#ffd24d' : 'rgba(220,220,220,0.65)';
  ctx.shadowColor = active ? '#ffb52a' : 'transparent'; ctx.shadowBlur = active ? 26 : 0;
  ctx.stroke(); ctx.shadowBlur = 0;
  ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 0.82, r * 0.77, 0, 0, Math.PI * 2);
  ctx.lineWidth = clamp(r * 0.05, 1.5, 9); ctx.strokeStyle = active ? '#fff3c4' : 'rgba(255,255,255,0.5)'; ctx.stroke();
  // Chevrons pointing through the ring.
  ctx.fillStyle = active ? '#ffd24d' : 'rgba(220,220,220,0.6)';
  for (const s of [-1, 1]) {
    const cx = p.x + s * r * 1.18, cy = p.y, u = clamp(r * 0.22, 4, 42);
    poly(ctx, [{ x: cx - s * u, y: cy - u }, { x: cx + s * u * 0.4, y: cy }, { x: cx - s * u, y: cy + u }], ctx.fillStyle);
  }
  drawObjectiveLabel(ctx, p, obj, active);
}

function drawObjectiveLabel(ctx, p, obj, active) {
  if (!active || p.dz > 3000 || p.dz < -10) return;
  const dist = Math.max(0, Math.round(p.dz));
  const text = `▼ ${dist} m`; // banner names the objective; the marker shows range
  ctx.font = `800 ${clamp(15 + p.scale * 5, 16, 30)}px system-ui, sans-serif`;
  const tw = ctx.measureText(text).width;
  const y = p.y - clamp(31 * p.scale, 10, 300) - 26;
  const lx = clamp(p.x, tw / 2 + 24, VIEW_W - tw / 2 - 24);
  ctx.fillStyle = active ? 'rgba(24,14,4,0.78)' : 'rgba(20,20,26,0.6)';
  roundRect(ctx, lx - tw / 2 - 13, y - 27, tw + 26, 38, 10); ctx.fill();
  ctx.strokeStyle = active ? '#ffd24d' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = active ? '#ffeec2' : '#d8dde6'; ctx.textAlign = 'center';
  ctx.fillText(text, lx, y);
}

function drawFire(ctx, G, obj, active) {
  const p = project(G, obj.x, 0, obj.z);
  if (!p || p.dz > 4200) return;
  const u = clamp(p.scale, 0.35, 7);
  // Burn scar + glow.
  ctx.beginPath(); ctx.ellipse(p.x, p.y, 60 * u, 15 * u, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(30,18,14,0.85)'; ctx.fill();
  const glow = ctx.createRadialGradient(p.x, p.y - 22 * u, 4, p.x, p.y - 22 * u, 125 * u);
  glow.addColorStop(0, 'rgba(255,140,40,0.68)'); glow.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = glow; ctx.fillRect(p.x - 130 * u, p.y - 150 * u, 260 * u, 160 * u);
  // Layered flickering flame tongues.
  const flames = obj.fireHealth ?? 1;
  for (let i = 0; i < 9; i++) {
    const fx = p.x + (hash01(i * 19 + Math.floor(obj.z)) - 0.5) * 88 * u;
    const flick = 0.75 + 0.45 * Math.sin(G.time * 9 + i * 2.4) * Math.cos(G.time * 5.3 + i);
    const fh = (50 + hash01(i * 7) * 58) * u * flick * flames;
    const fw = 16 * u;
    for (const [shrink, color] of [[1, '#e64a12'], [0.68, '#ff7a1e'], [0.4, '#ffc44d'], [0.2, '#fff0b0']]) {
      ctx.beginPath();
      ctx.moveTo(fx - fw * shrink, p.y);
      ctx.quadraticCurveTo(fx - fw * shrink * 0.4, p.y - fh * shrink * 0.62, fx + Math.sin(G.time * 6 + i) * 4 * u, p.y - fh * shrink);
      ctx.quadraticCurveTo(fx + fw * shrink * 0.4, p.y - fh * shrink * 0.62, fx + fw * shrink, p.y);
      ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    }
  }
  // Smoke column leaning with the wind.
  for (let i = 0; i < 6; i++) {
    const t = i / 6, sway = Math.sin(G.time * 0.9 + i * 1.3) * 10 * u + G.front.windKt * t * 3.2 * u;
    ctx.beginPath();
    ctx.arc(p.x + sway, p.y - (66 + i * 34) * u, (15 + i * 8) * u, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(52,42,48,${0.36 - t * 0.18})`; ctx.fill();
  }
  drawObjectiveLabel(ctx, { ...p, y: p.y - 158 * u }, obj, active);
}

function drawCamp(ctx, G, obj, active) {
  const p = project(G, obj.x, 0, obj.z);
  if (!p || p.dz > 3600) return;
  const u = clamp(p.scale, 0.35, 7);
  for (let i = 0; i < 3; i++) { // tents
    const tx = p.x + (i - 1) * 26 * u;
    poly(ctx, [{ x: tx - 13 * u, y: p.y }, { x: tx, y: p.y - 15 * u }, { x: tx + 13 * u, y: p.y }], i === 1 ? '#e86a2a' : '#d8c9a8');
    poly(ctx, [{ x: tx - 4 * u, y: p.y }, { x: tx, y: p.y - 9 * u }, { x: tx + 4 * u, y: p.y }], '#4a3226');
  }
  // Beacon pillar + crate marker.
  const top = project(G, obj.x, obj.altFt + 160, obj.z);
  if (top) {
    const grad = ctx.createLinearGradient(0, top.y, 0, p.y);
    grad.addColorStop(0, 'rgba(90,230,200,0)'); grad.addColorStop(1, 'rgba(90,230,200,0.4)');
    ctx.fillStyle = grad; ctx.fillRect(p.x - 3 * u, top.y, 6 * u, p.y - top.y);
  }
  const mp = project(G, obj.x, obj.altFt, obj.z);
  if (mp) {
    const s = clamp(11 * mp.scale, 7, 52);
    ctx.save(); ctx.translate(mp.x, mp.y); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = active ? '#2ee6c8' : 'rgba(200,220,220,0.7)';
    ctx.fillRect(-s / 2, -s / 2, s, s);
    ctx.strokeStyle = '#083a34'; ctx.lineWidth = 3; ctx.strokeRect(-s / 2, -s / 2, s, s);
    ctx.restore();
    drawObjectiveLabel(ctx, mp, obj, active);
  }
}

function drawPhotoArch(ctx, G, obj, active) {
  const p = project(G, obj.x, 0, obj.z);
  if (!p || p.dz > 3800) return;
  const u = clamp(p.scale, 0.35, 7);
  // Natural sandstone arch.
  ctx.strokeStyle = '#c65a33'; ctx.lineWidth = 17 * u; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(p.x, p.y, 52 * u, Math.PI * 1.02, Math.PI * 1.98); ctx.stroke();
  ctx.strokeStyle = '#e08a52'; ctx.lineWidth = 6 * u;
  ctx.beginPath(); ctx.arc(p.x, p.y, 58 * u, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  const mp = project(G, obj.x, obj.altFt, obj.z);
  if (mp) { // camera frame corners
    const s = clamp(26 * mp.scale, 12, 110), c = s * 0.34;
    ctx.strokeStyle = active ? '#7df0ff' : 'rgba(200,230,240,0.7)'; ctx.lineWidth = 5;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(mp.x + sx * s, mp.y + sy * s - sy * c);
      ctx.lineTo(mp.x + sx * s, mp.y + sy * s);
      ctx.lineTo(mp.x + sx * s - sx * c, mp.y + sy * s);
      ctx.stroke();
    }
    drawObjectiveLabel(ctx, mp, obj, active);
  }
}

function drawScoopZone(ctx, G, obj, active) {
  // Highlighted river stretch with chevron arrows: skim here, low and slow.
  for (let i = 0; i < 5; i++) {
    const z = obj.z - 260 + i * 130;
    const p = project(G, riverCenterX(z), 6, z);
    if (!p || p.dz > 3200) continue;
    const u = clamp(p.scale, 0.3, 6);
    ctx.strokeStyle = active ? 'rgba(125,240,255,0.95)' : 'rgba(180,220,230,0.5)';
    ctx.lineWidth = clamp(u * 2.2, 2, 12); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x - 20 * u, p.y - 7 * u); ctx.lineTo(p.x, p.y + 5 * u); ctx.lineTo(p.x + 20 * u, p.y - 7 * u);
    ctx.stroke();
  }
  const p = project(G, riverCenterX(obj.z), 130, obj.z);
  if (p) drawObjectiveLabel(ctx, p, obj, active);
}

// Dust devils + smoke-front murk.
function drawWeather(ctx, G) {
  if (G.front.id === 'devil') {
    for (let i = 0; i < 4; i++) {
      const z = Math.floor((G.plane.z + 700 + i * 950) / 950) * 950 + hash01(i * 43) * 300;
      const x = (hash01(Math.floor(z / 950) * 7 + i) * 2 - 1) * 170;
      const base = project(G, x, 0, z);
      if (!base || base.dz > 3400) continue;
      const u = clamp(base.scale, 0.3, 6);
      for (let s = 0; s < 7; s++) {
        const t = s / 7;
        ctx.beginPath();
        ctx.ellipse(base.x + Math.sin(G.time * 4 + s * 1.4) * 9 * u * t, base.y - s * 34 * u, (13 + t * 30) * u, 11 * u, 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(216,164,106,${0.30 - t * 0.17})`; ctx.fill();
      }
    }
  }
  if (G.front.smoke > 0.1) {
    const a = G.front.smoke * 0.34;
    const grad = ctx.createLinearGradient(0, VIEW_H * 0.25, 0, VIEW_H);
    grad.addColorStop(0, `rgba(70,58,60,${a})`); grad.addColorStop(1, `rgba(90,64,54,${a * 0.55})`);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

// ------------------------------------------------------------ drop predictor
function drawDropPredictor(ctx, G) {
  const obj = G.objectives[G.objIndex];
  if (!obj || obj.kind !== 'drop' || G.tankL < 40 || G.plane.yFt < 60) return;
  let x = G.plane.x, yFt = G.plane.yFt - 12, z = G.plane.z + 14;
  let vx = G.plane.vx, vy = G.plane.vsFpm / 60, vz = G.plane.speedKt * 0.514;
  ctx.fillStyle = 'rgba(160,240,255,0.95)';
  let impact = null;
  for (let i = 0; i < 46; i++) {
    const dt = 0.14;
    vy -= 32.2 * dt; x += vx * dt; yFt += vy * dt; z += vz * dt;
    if (yFt <= 0) { impact = { x, z }; break; }
    if (i % 2 === 0) {
      const p = project(G, x, yFt, z);
      if (p && p.dz > 330) { ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.scale * 1.5, 2, 7), 0, Math.PI * 2); ctx.fill(); }
    }
  }
  if (impact) {
    const p = project(G, impact.x, 2, impact.z);
    if (p && p.dz > 110) {
      const r = clamp(G.dropRadius * p.scale, 8, 190);
      ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * 0.3, 0, 0, Math.PI * 2);
      ctx.strokeStyle = '#7df0ff'; ctx.lineWidth = 4; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 0.55, r * 0.17, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(125,240,255,0.30)'; ctx.fill();
    }
  }
}

// ---------------------------------------------------------------- particles
function drawParticles(ctx, G) {
  for (const pt of G.particles) {
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    if (pt.screen) {
      ctx.globalAlpha = a; ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.sx, pt.sy, pt.size * (0.5 + a * 0.5), 0, Math.PI * 2); ctx.fill();
    } else {
      const p = project(G, pt.x, pt.yFt, pt.z);
      if (!p) continue;
      ctx.globalAlpha = a * 0.92; ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(pt.size * p.scale, 1, 30), 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------- chase aircraft
function drawAircraftChase(ctx, G) {
  const P = G.plane, ac = G.aircraft;
  const cx = VIEW_W / 2, cy = VIEW_H * 0.665 - P.pitch * 46;
  // Ground shadow racing below.
  const shadowY = cy + clamp(P.yFt * 0.16, 26, 210);
  ctx.beginPath(); ctx.ellipse(cx + 46, shadowY, 150, 20, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(40,16,10,${clamp(0.42 - P.yFt / 5200, 0.08, 0.42)})`; ctx.fill();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(P.bank * 0.62);
  ctx.scale(1, 1 - Math.abs(P.pitch) * 0.10);
  const paint = ac.paint, accent = ac.accent;

  // Pontoons with struts (river scoop plane).
  for (const s of [-1, 1]) {
    ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(s * 46, 34); ctx.lineTo(s * 92, 86); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(s * 18, 44); ctx.lineTo(s * 92, 86); ctx.stroke();
    const pont = ctx.createLinearGradient(0, 78, 0, 108);
    pont.addColorStop(0, '#f2e7ce'); pont.addColorStop(1, accent);
    ctx.fillStyle = pont;
    ctx.beginPath(); ctx.ellipse(s * 96, 96, 40, 21, s * -0.05, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(60,30,16,0.55)'; ctx.lineWidth = 2.5; ctx.stroke();
  }
  // Belly water tank with visible fill level.
  const tankFill = G.tankMax > 0 ? G.tankL / G.tankMax : 0;
  ctx.beginPath(); ctx.ellipse(0, 58, 58, 26, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#31424c'; ctx.fill();
  if (tankFill > 0.02) {
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, 58, 58, 26, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#1ba3ae'; ctx.fillRect(-58, 84 - tankFill * 52, 116, 52);
    ctx.restore();
  }
  ctx.strokeStyle = '#16222a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, 58, 58, 26, 0, 0, Math.PI * 2); ctx.stroke();
  if (G.scooping) { // scoop arm down, spray sheet
    ctx.strokeStyle = '#c8d4da'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(0, 76); ctx.lineTo(0, 118); ctx.stroke();
    ctx.fillStyle = 'rgba(170,240,255,0.75)';
    ctx.beginPath(); ctx.ellipse(0, 126, 66, 13, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Main wing (high-wing, slight dihedral, aileron + roundel detail).
  for (const s of [-1, 1]) {
    const wing = ctx.createLinearGradient(0, -66, 0, 6);
    wing.addColorStop(0, paint); wing.addColorStop(1, '#cbb491');
    poly(ctx, [
      { x: s * 26, y: -38 }, { x: s * 238, y: -66 }, { x: s * 252, y: -44 },
      { x: s * 236, y: -8 }, { x: s * 30, y: 8 },
    ], wing);
    ctx.strokeStyle = 'rgba(70,40,20,0.6)'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(s * 26, -38); ctx.lineTo(s * 238, -66); ctx.lineTo(s * 252, -44); ctx.lineTo(s * 236, -8); ctx.lineTo(s * 30, 8);
    ctx.closePath(); ctx.stroke();
    // Accent tip + roundel + aileron hinge line.
    poly(ctx, [{ x: s * 196, y: -59 }, { x: s * 238, y: -66 }, { x: s * 252, y: -44 }, { x: s * 212, y: -16 }], accent);
    ctx.beginPath(); ctx.arc(s * 138, -34, 21, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();
    ctx.beginPath(); ctx.arc(s * 138, -34, 12, 0, Math.PI * 2); ctx.fillStyle = '#fff6e0'; ctx.fill();
    ctx.beginPath(); ctx.arc(s * 138, -34, 5.5, 0, Math.PI * 2); ctx.fillStyle = '#14707a'; ctx.fill();
    ctx.strokeStyle = 'rgba(70,40,20,0.45)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(s * 92, -2); ctx.lineTo(s * 230, -16); ctx.stroke();
    // Nav light (red left / green right, blinking).
    const blink = (G.time % 1.1) < 0.72;
    ctx.beginPath(); ctx.arc(s * 248, -46, 7, 0, Math.PI * 2);
    ctx.fillStyle = blink ? (s < 0 ? '#ff3b30' : '#2ee66b') : 'rgba(120,120,120,0.6)'; ctx.fill();
  }
  // Fuselage tapering toward the nose (away from camera).
  const fus = ctx.createLinearGradient(-44, 0, 44, 0);
  fus.addColorStop(0, '#b99c72'); fus.addColorStop(0.42, paint); fus.addColorStop(0.58, '#fffaf0'); fus.addColorStop(1, '#a8885e');
  poly(ctx, [
    { x: -30, y: 52 }, { x: -40, y: -6 }, { x: -26, y: -86 }, { x: -13, y: -138 },
    { x: 13, y: -138 }, { x: 26, y: -86 }, { x: 40, y: -6 }, { x: 30, y: 52 },
  ], fus);
  ctx.strokeStyle = 'rgba(70,40,20,0.55)'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-30, 52); ctx.lineTo(-40, -6); ctx.lineTo(-26, -86); ctx.lineTo(-13, -138);
  ctx.lineTo(13, -138); ctx.lineTo(26, -86); ctx.lineTo(40, -6); ctx.lineTo(30, 52);
  ctx.stroke();
  // Accent cheatline + tail band.
  poly(ctx, [{ x: -37, y: 18 }, { x: 37, y: 18 }, { x: 33, y: 40 }, { x: -33, y: 40 }], accent);
  // Cockpit glass with golden reflection.
  const glass = ctx.createLinearGradient(0, -104, 0, -44);
  glass.addColorStop(0, '#bfeef2'); glass.addColorStop(0.5, '#2a7d8c'); glass.addColorStop(1, '#123c46');
  poly(ctx, [{ x: -24, y: -46 }, { x: -20, y: -92 }, { x: 0, y: -104 }, { x: 20, y: -92 }, { x: 24, y: -46 }], glass);
  ctx.strokeStyle = '#20303a'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-24, -46); ctx.lineTo(-20, -92); ctx.lineTo(0, -104); ctx.lineTo(20, -92); ctx.lineTo(24, -46); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -104); ctx.lineTo(0, -46); ctx.stroke();
  ctx.fillStyle = 'rgba(255,220,150,0.65)';
  poly(ctx, [{ x: -18, y: -88 }, { x: -4, y: -98 }, { x: -8, y: -58 }, { x: -20, y: -52 }], 'rgba(255,220,150,0.55)');
  // Engine cowling + spinning prop disc at the nose.
  ctx.beginPath(); ctx.ellipse(0, -140, 24, 17, 0, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();
  ctx.beginPath(); ctx.ellipse(0, -152, 62, 13, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(40,34,30,${0.20 + P.throttle * 0.22})`; ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,210,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, -152, 62, 13, 0, 0, Math.PI * 2); ctx.stroke();
  // Tailplane + fin (nearest the camera, big and readable).
  for (const s of [-1, 1]) {
    poly(ctx, [{ x: s * 12, y: 44 }, { x: s * 118, y: 30 }, { x: s * 126, y: 50 }, { x: s * 16, y: 66 }], paint);
    poly(ctx, [{ x: s * 92, y: 35 }, { x: s * 118, y: 30 }, { x: s * 126, y: 50 }, { x: s * 100, y: 54 }], accent);
  }
  poly(ctx, [{ x: -7, y: 66 }, { x: -6, y: -6 }, { x: 16, y: -22 }, { x: 20, y: 66 }], accent);
  ctx.fillStyle = '#fff6e0'; ctx.font = '900 21px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.save(); ctx.translate(7, 44); ctx.rotate(-Math.PI / 2); ctx.fillText('REDWALL', 0, 7); ctx.restore();
  // Landing gear legs when down.
  if (P.gear > 0.4) {
    ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 30, 52); ctx.lineTo(s * 58, 104); ctx.stroke();
      ctx.beginPath(); ctx.arc(s * 60, 112, 15, 0, Math.PI * 2); ctx.fillStyle = '#22252a'; ctx.fill();
      ctx.beginPath(); ctx.arc(s * 60, 112, 6.5, 0, Math.PI * 2); ctx.fillStyle = '#c8ccd2'; ctx.fill();
    }
  }
  ctx.restore();
}

// ------------------------------------------------------------------ cockpit
function drawGauge(ctx, x, y, r, label, valueText, frac, redFrom = null) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#10161c'; ctx.fill();
  ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 3.5; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.86, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,220,160,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72);
    ctx.lineTo(x + Math.cos(a) * r * 0.84, y + Math.sin(a) * r * 0.84);
    ctx.strokeStyle = redFrom !== null && i / 10 >= redFrom ? '#ff5544' : '#ffe9b8';
    ctx.lineWidth = i % 5 === 0 ? 3.5 : 2; ctx.stroke();
  }
  const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.beginPath(); ctx.moveTo(x, y);
  ctx.lineTo(x + Math.cos(na) * r * 0.74, y + Math.sin(na) * r * 0.74);
  ctx.strokeStyle = '#ffd24d'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.13, 0, Math.PI * 2); ctx.fillStyle = '#e8e0d0'; ctx.fill();
  ctx.fillStyle = '#ffb347'; ctx.font = `800 ${Math.round(r * 0.30)}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.fillText(label, x, y + r * 0.52);
  ctx.fillStyle = '#ffffff'; ctx.font = `900 ${Math.round(r * 0.40)}px system-ui, sans-serif`;
  ctx.fillText(valueText, x, y + r * 0.86);
}

function drawCockpit(ctx, G) {
  const P = G.plane;
  // Nose + prop blur ahead.
  const noseY = VIEW_H * 0.60 - P.pitch * 60;
  ctx.beginPath(); ctx.ellipse(VIEW_W / 2, noseY + 66, 118, 62, 0, Math.PI, Math.PI * 2);
  ctx.fillStyle = G.aircraft.accent; ctx.fill();
  ctx.beginPath(); ctx.ellipse(VIEW_W / 2, noseY, 215, 30, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(36,30,28,${0.16 + P.throttle * 0.20})`; ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,210,0.45)'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(VIEW_W / 2, noseY, 215, 30, 0, 0, Math.PI * 2); ctx.stroke();
  // Windshield pillars.
  ctx.fillStyle = '#1c242c';
  poly(ctx, [{ x: 0, y: VIEW_H }, { x: 0, y: 120 }, { x: 120, y: 0 }, { x: 210, y: 0 }, { x: 150, y: VIEW_H }], '#1c242c');
  poly(ctx, [{ x: VIEW_W, y: VIEW_H }, { x: VIEW_W, y: 120 }, { x: VIEW_W - 120, y: 0 }, { x: VIEW_W - 210, y: 0 }, { x: VIEW_W - 150, y: VIEW_H }], '#1c242c');
  ctx.fillRect(0, 0, VIEW_W, 34);
  // Dashboard with lit amber instruments.
  const dashY = VIEW_H * 0.665;
  const dash = ctx.createLinearGradient(0, dashY, 0, VIEW_H);
  dash.addColorStop(0, '#2a343e'); dash.addColorStop(0.14, '#1a222a'); dash.addColorStop(1, '#0d1218');
  ctx.beginPath();
  ctx.moveTo(90, VIEW_H); ctx.lineTo(120, dashY + 30);
  ctx.quadraticCurveTo(VIEW_W / 2, dashY - 58, VIEW_W - 120, dashY + 30);
  ctx.lineTo(VIEW_W - 90, VIEW_H); ctx.closePath();
  ctx.fillStyle = dash; ctx.fill();
  ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 3; ctx.stroke();
  const gy = dashY + 118, gr = 76;
  drawGauge(ctx, 268, gy, gr, 'ALT FT', String(Math.round(P.yFt)), P.yFt / 4000);
  drawGauge(ctx, 452, gy, gr, 'SPEED KT', String(Math.round(P.speedKt)), P.speedKt / 200, 0.88);
  drawGauge(ctx, 640, gy - 14, gr + 10, 'HEADING', String(Math.round(P.heading)).padStart(3, '0') + '°', (P.heading % 360) / 360);
  drawGauge(ctx, 828, gy, gr, 'VERT FT/M', String(Math.round(P.vsFpm / 100) * 100), 0.5 + P.vsFpm / 4000);
  drawGauge(ctx, 1012, gy, gr, 'FUEL', Math.round(G.fuelMax ? G.fuelL / G.fuelMax * 100 : 0) + '%', G.fuelMax ? G.fuelL / G.fuelMax : 0);
  // Tank + throttle strip under the gauges.
  ctx.fillStyle = '#ffb347'; ctx.font = '800 19px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(`WATER ${Math.round(G.tankL)} / ${G.tankMax} L`, 196, VIEW_H - 34);
  ctx.fillStyle = '#10161c'; roundRect(ctx, 430, VIEW_H - 52, 330, 24, 8); ctx.fill();
  ctx.fillStyle = '#1ba3ae'; roundRect(ctx, 433, VIEW_H - 49, 324 * (G.tankMax ? G.tankL / G.tankMax : 0), 18, 6); ctx.fill();
  ctx.fillStyle = '#ffb347'; ctx.fillText(`THR ${Math.round(P.throttle * 100)}%`, 800, VIEW_H - 34);
  ctx.fillStyle = '#10161c'; roundRect(ctx, 940, VIEW_H - 52, 180, 24, 8); ctx.fill();
  ctx.fillStyle = '#ffb347'; roundRect(ctx, 943, VIEW_H - 49, 174 * P.throttle, 18, 6); ctx.fill();
  // Annunciator lights: gear / flaps / stall / low fuel, lit amber or green.
  const lamps = [
    ['GEAR', P.gear > 0.5 ? '#2ee66b' : '#ffb347'],
    ['FLAP', P.flaps ? '#2ee66b' : '#3a4652'],
    ['STALL', G.stalled ? '#ff3b30' : '#3a4652'],
    ['FUEL', G.fuelMax && G.fuelL / G.fuelMax < 0.15 ? '#ffb347' : '#3a4652'],
    ['TANK', G.tankMax && G.tankL / G.tankMax > 0.9 ? '#2ee6c8' : G.tankL > 40 ? '#1ba3ae' : '#3a4652'],
  ];
  lamps.forEach(([label, color], i) => {
    const lx = VIEW_W / 2 - 190 + i * 96, ly = dashY + 6;
    ctx.fillStyle = '#0d1218'; roundRect(ctx, lx - 40, ly - 17, 80, 34, 8); ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = color; ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(label, lx, ly + 6);
  });
  // Yoke.
  ctx.save(); ctx.translate(VIEW_W / 2, VIEW_H - 30); ctx.rotate(P.bank * 0.7);
  ctx.strokeStyle = '#0a0e12'; ctx.lineWidth = 17; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 26, 74, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 30); ctx.lineTo(0, 84); ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------- HUD
function hudPanel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(14,18,24,0.72)';
  roundRect(ctx, x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,179,71,0.85)'; ctx.lineWidth = 2.5; ctx.stroke();
}

function drawMinimap(ctx, G) {
  const mx = VIEW_W - 252, my = 118, mw = 228, mh = 196;
  hudPanel(ctx, mx, my, mw, mh);
  ctx.save();
  ctx.beginPath(); roundRect(ctx, mx + 3, my + 3, mw - 6, mh - 6, 12); ctx.clip();
  // (title drawn last, on a pill, so strip markers cannot strike through it)
  const zMin = Math.max(0, G.plane.z - 500), zMax = G.plane.z + 3600;
  const mapX = (x) => mx + mw / 2 + x * 0.34;
  const mapY = (z) => my + mh - 16 - ((z - zMin) / Math.max(1, zMax - zMin)) * (mh - 52);
  // River trace.
  ctx.beginPath();
  for (let z = zMin; z <= zMax; z += 220) {
    const px = mapX(riverCenterX(z)), py = mapY(z);
    z === zMin ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.strokeStyle = '#1ba3ae'; ctx.lineWidth = 5; ctx.stroke();
  // Strips + objectives.
  for (const s of G.strips) {
    ctx.fillStyle = '#f5eedd'; ctx.fillRect(mapX(s.x) - 9, mapY(s.z) - 3, 18, 6);
  }
  G.objectives.forEach((o, i) => {
    if (o.done) return;
    ctx.beginPath(); ctx.arc(mapX(o.x), mapY(o.z), i === G.objIndex ? 7 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = o.kind === 'drop' ? '#ff6a2a' : i === G.objIndex ? '#ffd24d' : '#9fd8e8'; ctx.fill();
  });
  // Aircraft arrow.
  const ax = mapX(G.plane.x), ay = mapY(G.plane.z);
  ctx.save(); ctx.translate(ax, ay); ctx.rotate(G.plane.bank * 0.5);
  poly(ctx, [{ x: 0, y: -11 }, { x: 8, y: 9 }, { x: 0, y: 4 }, { x: -8, y: 9 }], '#ffffff');
  ctx.restore(); // aircraft arrow transform
  ctx.fillStyle = 'rgba(14,18,24,0.88)';
  roundRect(ctx, mx + 8, my + 7, 122, 26, 8); ctx.fill();
  ctx.fillStyle = '#ffb347'; ctx.font = '800 16px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('CANYON MAP', mx + 16, my + 25);
  ctx.restore(); // minimap clip
}

function drawHud(ctx, G) {
  const P = G.plane;
  // Primary flight data — huge, thumbnail-legible.
  hudPanel(ctx, 18, 16, 408, 92);
  const cells = [
    ['ALT', String(Math.round(P.yFt)), 'FT'],
    ['SPD', String(Math.round(P.speedKt)), 'KT'],
    ['HDG', String(Math.round(P.heading)).padStart(3, '0') + '°', ''],
  ];
  cells.forEach(([label, value, unit], i) => {
    const x = 38 + i * 136;
    ctx.fillStyle = '#ffb347'; ctx.font = '800 17px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(label, x, 42);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 46px system-ui, sans-serif';
    ctx.fillText(value, x, 90);
    if (unit) {
      const w = ctx.measureText(value).width;
      ctx.fillStyle = '#9fd8e8'; ctx.font = '800 16px system-ui, sans-serif';
      ctx.fillText(unit, x + w + 5, 90);
    }
  });
  // Score / credits / sortie.
  hudPanel(ctx, VIEW_W - 252, 16, 228, 92);
  ctx.fillStyle = '#ffb347'; ctx.font = '800 16px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(`SORTIE ${G.sortieIndex + 1} · ${G.front.name.toUpperCase()}`, VIEW_W - 236, 40);
  ctx.fillStyle = '#ffffff'; ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText(`★ ${Math.round(G.displayScore)}`, VIEW_W - 236, 78);
  ctx.fillStyle = '#ffe9b8'; ctx.font = '800 19px system-ui, sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(`${G.credits} cr`, VIEW_W - 40, 78);
  drawMinimap(ctx, G);
  // Objective banner.
  const obj = G.objectives[G.objIndex];
  if (obj && G.mode === 'flight') {
    const dist = Math.max(0, Math.round(obj.z - P.z));
    const text = `▶ ${obj.label} — ${dist} m`;
    ctx.font = '900 27px system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(24,14,4,0.82)';
    roundRect(ctx, VIEW_W / 2 - tw / 2 - 20, 18, tw + 40, 50, 13); ctx.fill();
    ctx.strokeStyle = '#ffd24d'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#ffeec2'; ctx.textAlign = 'center';
    ctx.fillText(text, VIEW_W / 2, 53);
    // Off-centre direction arrow toward the objective.
    const dx = obj.x - P.x;
    if (Math.abs(dx) > 55 && obj.kind !== 'scoop') {
      ctx.fillStyle = '#ffd24d'; ctx.font = '900 44px system-ui, sans-serif';
      ctx.fillText(dx > 0 ? '➤' : '◀', VIEW_W / 2 + (dx > 0 ? tw / 2 + 52 : -tw / 2 - 52), 58);
    }
  }
  // Fuel / tank / damage cluster, bottom right.
  if (G.view === 'chase') {
    const bx = VIEW_W - 322, by = VIEW_H - 132;
    hudPanel(ctx, bx, by, 304, 114);
    const bar = (label, frac, color, y, text) => {
      ctx.fillStyle = '#ffb347'; ctx.font = '800 16px system-ui, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(label, bx + 14, y + 4);
      ctx.fillStyle = '#10161c'; roundRect(ctx, bx + 76, y - 13, 142, 19, 6); ctx.fill();
      ctx.fillStyle = color; roundRect(ctx, bx + 78, y - 11, 138 * clamp(frac, 0, 1), 15, 5); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = '800 16px system-ui, sans-serif';
      ctx.fillText(text, bx + 224, y + 4);
    };
    bar('FUEL', G.fuelMax ? G.fuelL / G.fuelMax : 0, G.fuelL / G.fuelMax < 0.18 ? '#ff5544' : '#ffb347', by + 32, Math.round(G.fuelL) + 'L');
    bar('WATER', G.tankMax ? G.tankL / G.tankMax : 0, '#1ba3ae', by + 62, Math.round(G.tankL) + 'L');
    // Per-surface damage pips.
    ctx.fillStyle = '#ffb347'; ctx.font = '800 16px system-ui, sans-serif';
    ctx.fillText('DMG', bx + 14, by + 96);
    ['wing', 'engine', 'tail', 'gear'].forEach((part, i) => {
      const d = G.damage[part];
      ctx.fillStyle = d < 0.25 ? '#2ee66b' : d < 0.55 ? '#ffd24d' : '#ff5544';
      roundRect(ctx, bx + 76 + i * 56, by + 80, 48, 17, 5); ctx.fill();
      ctx.fillStyle = '#14100a'; ctx.font = '900 12px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(part.toUpperCase(), bx + 100 + i * 56, by + 93);
    });
    ctx.textAlign = 'left';
  }
  // Radio log, bottom left.
  const radio = G.radio.slice(-4);
  if (radio.length) {
    const radioBottom = G.view === 'cockpit' ? VIEW_H - 292 : VIEW_H - 18;
    ctx.font = '700 18px system-ui, sans-serif'; ctx.textAlign = 'left';
    const radioW = Math.min(600, Math.max(...radio.map(l => ctx.measureText(l).width)) + 34);
    hudPanel(ctx, 18, radioBottom - radio.length * 27 - 14, radioW, radio.length * 27 + 14);
    radio.forEach((line, i) => {
      ctx.fillStyle = i === radio.length - 1 ? '#c8f4e8' : 'rgba(200,220,225,0.62)';
      ctx.fillText(line, 34, radioBottom - 12 - (radio.length - 1 - i) * 27);
    });
  }
  // Centre reticle + flight-path marker.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(VIEW_W / 2, VIEW_H * 0.44, 17, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(VIEW_W / 2 - 34, VIEW_H * 0.44); ctx.lineTo(VIEW_W / 2 - 22, VIEW_H * 0.44);
  ctx.moveTo(VIEW_W / 2 + 22, VIEW_H * 0.44); ctx.lineTo(VIEW_W / 2 + 34, VIEW_H * 0.44);
  ctx.stroke();
  // Warnings.
  const warnings = [];
  if (G.stalled) warnings.push(['STALL — NOSE DOWN', '#ff5544']);
  else if (G.fuelL / Math.max(1, G.fuelMax) < 0.15 && G.mode === 'flight') warnings.push(['LOW FUEL', '#ffb347']);
  if (G.stripClosed && G.mode === 'flight') warnings.push(['HOME STRIP CLOSED — DIVERT OR PUSH (V)', '#ff8a5a']);
  warnings.forEach(([text, color], i) => {
    if ((G.time * 2 + i) % 2 < 1.55) {
      ctx.font = '900 30px system-ui, sans-serif';
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(30,8,4,0.85)';
      roundRect(ctx, VIEW_W / 2 - tw / 2 - 18, 150 + i * 52, tw + 36, 46, 11); ctx.fill();
      ctx.fillStyle = color; ctx.textAlign = 'center';
      ctx.fillText(text, VIEW_W / 2, 183 + i * 52);
    }
  });
  // Floating score text (juice).
  for (const f of G.floaters) {
    ctx.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
    ctx.font = `900 ${f.size}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(20,10,4,0.8)';
    ctx.strokeText(f.text, f.sx, f.sy);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.sx, f.sy);
  }
  ctx.globalAlpha = 1;
  // Gear / flap / camera status chips.
  ctx.font = '800 17px system-ui, sans-serif'; ctx.textAlign = 'left';
  const chips = [
    `GEAR ${P.gear > 0.5 ? 'DOWN' : 'UP'}`,
    `FLAPS ${P.flaps ? 'DOWN' : 'UP'}`,
    G.view === 'chase' ? 'CHASE CAM' : 'COCKPIT',
    G.muted ? 'SOUND OFF' : 'SOUND ON',
  ];
  chips.forEach((chip, i) => {
    const w = ctx.measureText(chip).width + 24;
    ctx.fillStyle = 'rgba(14,18,24,0.66)';
    roundRect(ctx, 18 + i * 148, 122, Math.max(w, 132), 32, 9); ctx.fill();
    ctx.fillStyle = '#c8e8f0'; ctx.fillText(chip, 30 + i * 148, 144);
  });
}

// Final-approach aid: PAPI lights + glidepath readout near the strip.
function drawApproachAid(ctx, G) {
  const obj = G.objectives[G.objIndex];
  if (!obj || obj.kind !== 'land' || G.mode !== 'flight') return;
  const dz = obj.z - G.plane.z;
  if (dz > 3000 || dz < -200) return;
  const idealFt = Math.max(0, dz * 0.24); // 0.24 ft/m ≈ 7.3% — matches descending from objective altitude over the 2.55 km final
  const err = G.plane.yFt - idealFt;
  const p = project(G, obj.x - 34, 6, obj.z - 330);
  if (p) {
    for (let i = 0; i < 4; i++) {
      const onPath = Math.abs(err) < 90;
      const white = onPath ? i < 2 : err > 0 ? i < 3 : i < 1;
      ctx.beginPath(); ctx.arc(p.x + i * clamp(p.scale * 7, 7, 34), p.y, clamp(p.scale * 2.6, 3.5, 13), 0, Math.PI * 2);
      ctx.fillStyle = white ? '#ffffff' : '#ff3b30'; ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2; ctx.stroke();
    }
  }
  const label = Math.abs(err) < 90 ? 'ON GLIDEPATH' : err > 0 ? `HIGH +${Math.round(err)} FT` : `LOW ${Math.round(err)} FT`;
  ctx.font = '900 24px system-ui, sans-serif'; ctx.textAlign = 'center';
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = 'rgba(14,18,24,0.8)';
  roundRect(ctx, VIEW_W / 2 - tw / 2 - 16, VIEW_H - 196, tw + 32, 42, 10); ctx.fill();
  ctx.fillStyle = Math.abs(err) < 90 ? '#2ee66b' : '#ffb347';
  ctx.fillText(label, VIEW_W / 2, VIEW_H - 167);
}

// ------------------------------------------------------------------- scene
export function drawScene(ctx, G) {
  ctx.save();
  // Screen shake from trauma (decays in game.js).
  if (G.trauma > 0.003) {
    const mag = G.trauma * G.trauma * 26;
    ctx.translate((Math.random() * 2 - 1) * mag, (Math.random() * 2 - 1) * mag);
  }
  drawSky(ctx, G);
  drawFarMesas(ctx, G);
  drawCanyon(ctx, G);
  for (const strip of G.strips) {
    if (Math.abs(strip.z - G.plane.z) < 4600) drawRunway(ctx, G, strip);
  }
  drawProps(ctx, G);
  // Objectives far-to-near so nearer markers overlap correctly.
  const sorted = G.objectives
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => !o.done && o.z - G.plane.z > -260)
    .sort((a, b) => b.o.z - a.o.z);
  for (const { o, i } of sorted) {
    const active = i === G.objIndex;
    if (o.kind === 'ring') drawRing(ctx, G, o, active);
    else if (o.kind === 'drop') drawFire(ctx, G, o, active);
    else if (o.kind === 'deliver') drawCamp(ctx, G, o, active);
    else if (o.kind === 'photo') drawPhotoArch(ctx, G, o, active);
    else if (o.kind === 'scoop') drawScoopZone(ctx, G, o, active);
  }
  drawWeather(ctx, G);
  drawParticles(ctx, G);
  drawDropPredictor(ctx, G);
  if (G.view === 'cockpit') drawCockpit(ctx, G);
  else drawAircraftChase(ctx, G);
  ctx.restore();
  // Damage / event flash + vignette.
  if (G.flash > 0.01) {
    ctx.fillStyle = `rgba(${G.flashColor},${G.flash * 0.4})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
  const vig = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
  vig.addColorStop(0, 'rgba(30,10,20,0)'); vig.addColorStop(1, 'rgba(30,10,20,0.34)');
  ctx.fillStyle = vig; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  drawApproachAid(ctx, G);
  drawHud(ctx, G);
}
