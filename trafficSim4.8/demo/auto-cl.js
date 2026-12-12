(() => {
'use strict';

const CAR_LENGTH = 5.6;
const CAR_WIDTH = 2.6;
const WHEELBASE = 3.4;
const REAR_OVERHANG = 1.2;
const NOSE = CAR_LENGTH - REAR_OVERHANG;
const MAX_STEER = 0.55;
const KAPPA_MAX = Math.tan(MAX_STEER) / WHEELBASE;
const V_CRUISE = 8;
const ACCEL = 4.5;
const DECEL = 7.5;
const LOOKAHEAD_MIN = 4;
const LOOKAHEAD_MAX = 13;
const LOOKAHEAD_K = 0.55;
const PLAN_HZ = 10;
const LOOKAHEAD_S = 40;
const CONE_R = 0.45;
const CLEAR_SOFT = 0.35;
const ROAD_W = 14;
const LANE_W = 3.5;
const APPROACH = 80;
const BOX = 14;
const HALF_BOX = BOX / 2;
const LANE_OFF = LANE_W / 2;

const asphalt = {
  roads: [
    { x: -ROAD_W / 2, y: -HALF_BOX - APPROACH, w: ROAD_W, h: APPROACH + BOX + APPROACH },
    { x: -HALF_BOX - APPROACH, y: -ROAD_W / 2, w: APPROACH + BOX + APPROACH, h: ROAD_W },
  ],
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const hypot = Math.hypot;
const angDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

function bezierPoint(c, t) {
  const u = 1 - t, uu = u * u, tt = t * t;
  return {
    x: uu * u * c.x1 + 3 * uu * t * c.c1x + 3 * u * tt * c.c2x + tt * t * c.x2,
    y: uu * u * c.y1 + 3 * uu * t * c.c1y + 3 * u * tt * c.c2y + tt * t * c.y2,
  };
}
function bezierTangent(c, t) {
  const u = 1 - t;
  const dx = 3 * u * u * (c.c1x - c.x1) + 6 * u * t * (c.c2x - c.c1x) + 3 * t * t * (c.x2 - c.c2x);
  const dy = 3 * u * u * (c.c1y - c.y1) + 6 * u * t * (c.c2y - c.c1y) + 3 * t * t * (c.y2 - c.c2y);
  const len = hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}
function buildLaneCurve(a, b) {
  const dist = hypot(b.x - a.x, b.y - a.y);
  const handle = Math.max(dist * 0.58, HALF_BOX * 0.42);
  return {
    x1: a.x, y1: a.y,
    c1x: a.x + a.tdx * handle, c1y: a.y + a.tdy * handle,
    c2x: b.x - b.tdx * handle, c2y: b.y - b.tdy * handle,
    x2: b.x, y2: b.y,
  };
}

function quinticCoeffs(d0, d0p, d0pp, d1, S) {
  const a0 = d0, a1 = d0p, a2 = 0.5 * d0pp;
  const S2 = S * S, S3 = S2 * S, S4 = S3 * S, S5 = S4 * S;
  const r0 = d1 - a0 - a1 * S - a2 * S2;
  const r1 = -a1 - 2 * a2 * S;
  const r2 = -2 * a2;
  const a3 = (10 * r0 - 4 * S * r1 - 0.5 * S2 * r2) / S3;
  const a4 = (-15 * r0 + 7 * S * r1 + S2 * r2) / S4;
  const a5 = (6 * r0 - 3 * S * r1 - 0.5 * S2 * r2) / S5;
  return [a0, a1, a2, a3, a4, a5];
}
function evalQuintic(c, u) {
  const [a0, a1, a2, a3, a4, a5] = c;
  const u2 = u * u, u3 = u2 * u, u4 = u3 * u, u5 = u4 * u;
  return {
    d: a0 + a1 * u + a2 * u2 + a3 * u3 + a4 * u4 + a5 * u5,
    dp: a1 + 2 * a2 * u + 3 * a3 * u2 + 4 * a4 * u3 + 5 * a5 * u4,
    dpp: 2 * a2 + 6 * a3 * u + 12 * a4 * u2 + 20 * a5 * u3,
  };
}

function buildReference() {
  const enter = { x: LANE_OFF, y: -HALF_BOX, tdx: 0, tdy: 1 };
  const exit = { x: -HALF_BOX, y: LANE_OFF, tdx: -1, tdy: 0 };
  const curve = buildLaneCurve(enter, exit);
  const samples = [];
  const step = 0.5;
  let s = 0;
  const yStart = -(HALF_BOX + APPROACH);
  for (let y = yStart; y < -HALF_BOX; y += step) {
    samples.push({ s, x: LANE_OFF, y, tx: 0, ty: 1, nx: -1, ny: 0, kappa: 0, region: 'approach' });
    s += step;
  }
  samples.push({ s, x: enter.x, y: enter.y, tx: 0, ty: 1, nx: -1, ny: 0, kappa: 0, region: 'approach' });
  const sEnter = s;
  const N = 80;
  let prev = bezierPoint(curve, 0);
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    const p = bezierPoint(curve, t);
    const tan = bezierTangent(curve, t);
    const ds = hypot(p.x - prev.x, p.y - prev.y);
    s += ds;
    const tanPrev = bezierTangent(curve, (i - 1) / N);
    const dAng = angDiff(Math.atan2(tan.y, tan.x), Math.atan2(tanPrev.y, tanPrev.x));
    const kappa = ds > 1e-6 ? dAng / ds : 0;
    samples.push({
      s, x: p.x, y: p.y, tx: tan.x, ty: tan.y,
      nx: -tan.y, ny: tan.x, kappa, region: 'turn',
    });
    prev = p;
  }
  const sExit = s;
  for (let x = -HALF_BOX - step; x >= -(HALF_BOX + APPROACH); x -= step) {
    s += step;
    samples.push({ s, x, y: LANE_OFF, tx: -1, ty: 0, nx: 0, ny: -1, kappa: 0, region: 'exit' });
  }
  return { samples, length: s, sEnter, sExit, curve };
}

const REF = buildReference();

function sampleRef(s) {
  const arr = REF.samples;
  s = clamp(s, 0, REF.length);
  let lo = 0, hi = arr.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].s < s) lo = mid; else hi = mid;
  }
  const a = arr[lo], b = arr[hi];
  const span = b.s - a.s || 1;
  const t = (s - a.s) / span;
  const tx = lerp(a.tx, b.tx, t), ty = lerp(a.ty, b.ty, t);
  const nlen = hypot(tx, ty) || 1;
  return {
    s,
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    tx: tx / nlen, ty: ty / nlen,
    nx: -(ty / nlen), ny: tx / nlen,
    kappa: lerp(a.kappa, b.kappa, t),
    region: t < 0.5 ? a.region : b.region,
  };
}

function projectFrenet(x, y) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < REF.samples.length; i++) {
    const p = REF.samples[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  const p = REF.samples[best];
  const dx = x - p.x, dy = y - p.y;
  const along = dx * p.tx + dy * p.ty;
  const s = clamp(p.s + along, 0, REF.length);
  const refined = sampleRef(s);
  const rdx = x - refined.x, rdy = y - refined.y;
  return {
    s,
    d: rdx * refined.nx + rdy * refined.ny,
    heading: Math.atan2(refined.ty, refined.tx),
    ref: refined,
  };
}

function egoCorners(x, y, heading) {
  const c = Math.cos(heading), s = Math.sin(heading);
  const corners = [
    { lx: -REAR_OVERHANG, ly: -CAR_WIDTH / 2 },
    { lx: -REAR_OVERHANG, ly: CAR_WIDTH / 2 },
    { lx: NOSE, ly: CAR_WIDTH / 2 },
    { lx: NOSE, ly: -CAR_WIDTH / 2 },
  ];
  return corners.map(p => ({
    x: x + p.lx * c - p.ly * s,
    y: y + p.lx * s + p.ly * c,
  }));
}

function footprintClearance(x, y, heading, cones) {
  const corners = egoCorners(x, y, heading);
  let minGap = Infinity;
  let hit = false;
  for (const cone of cones) {
    const ax = corners[1].x - corners[0].x, ay = corners[1].y - corners[0].y;
    const bx = corners[3].x - corners[0].x, by = corners[3].y - corners[0].y;
    const al = hypot(ax, ay) || 1, bl = hypot(bx, by) || 1;
    const ux = ax / al, uy = ay / al, vx = bx / bl, vy = by / bl;
    const dx = cone.x - corners[0].x, dy = cone.y - corners[0].y;
    const pu = dx * ux + dy * uy;
    const pv = dx * vx + dy * vy;
    const qu = clamp(pu, 0, al);
    const qv = clamp(pv, 0, bl);
    const qx = corners[0].x + qu * ux + qv * vx;
    const qy = corners[0].y + qu * uy + qv * vy;
    const gap = hypot(cone.x - qx, cone.y - qy) - CONE_R;
    if (gap < minGap) minGap = gap;
    if (gap <= 0) hit = true;
  }
  if (!cones.length) minGap = 10;
  return { hit, minGap, corners };
}

function pointOnAsphalt(x, y) {
  for (const r of asphalt.roads) {
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true;
  }
  return false;
}

function measureCorridor(s0, conesList) {
  const halfW = CAR_WIDTH / 2;
  let peakBlock = 0;
  let minClear = 10;
  let conflictS = null;
  const end = Math.min(REF.length, s0 + LOOKAHEAD_S);
  for (let s = s0; s <= end; s += 0.5) {
    const p = sampleRef(s);
    const heading = Math.atan2(p.ty, p.tx);
    let occupied = 0;
    const bins = 8;
    for (let i = 0; i < bins; i++) {
      const lat = -halfW + (i + 0.5) * (CAR_WIDTH / bins);
      const px = p.x + p.nx * lat;
      const py = p.y + p.ny * lat;
      for (const c of conesList) {
        if (hypot(px - c.x, py - c.y) <= CONE_R + 0.05) { occupied++; break; }
      }
    }
    const block = occupied / bins;
    if (block > peakBlock) peakBlock = block;
    const fc = footprintClearance(p.x, p.y, heading, conesList);
    if (fc.minGap < minClear) minClear = fc.minGap;
    if (fc.hit && conflictS == null) conflictS = s;
  }
  return { blockage: peakBlock, clearance: clamp(minClear / 4, 0, 1), minGap: minClear, conflictS };
}

const HORIZONS = [15, 25, 40];
const OFFSETS = [-6, -4, -3, -2, -1, 0, 1, 2, 3, 4, 6];

function pathHeading(s, d, dp) {
  const p = sampleRef(s);
  return Math.atan2(p.ty, p.tx) + Math.atan(dp);
}

function evaluateCandidate(d0, d0p, d0pp, d1, S, s0, conesList, lastPath) {
  if (S < 2) return null;
  const coeffs = quinticCoeffs(d0, d0p, d0pp, d1, S);
  const pts = [];
  let costD = 0, costK = 0, costDk = 0, costClear = 0;
  let minGap = 10;
  let maxAbsD = 0;
  let prevKappa = null;
  let hit = false;
  let offRoad = false;
  let badKappa = false;
  const ds = 0.5;
  for (let u = 0; u <= S + 1e-6; u += ds) {
    const uu = Math.min(u, S);
    const q = evalQuintic(coeffs, uu);
    const d = q.d, dp = q.dp, dpp = q.dpp;
    const s = s0 + uu;
    if (s > REF.length) break;
    const heading = pathHeading(s, d, dp);
    const p = sampleRef(s);
    const x = p.x + p.nx * d;
    const y = p.y + p.ny * d;
    const denom = 1 - d * p.kappa;
    const kappa = Math.abs(denom) > 1e-3 ? (p.kappa + dpp) / denom : p.kappa + dpp;
    if (Math.abs(kappa) > KAPPA_MAX * 1.05) badKappa = true;

    const inBox = Math.abs(x) <= HALF_BOX + 1.5 && Math.abs(y) <= HALF_BOX + 1.5;
    const corners = egoCorners(x, y, heading);
    let asphaltHits = 0;
    for (const c of corners) {
      if (!pointOnAsphalt(c.x, c.y)) asphaltHits++;
    }
    // Strict on approach/exit legs; inside the box allow 1-2 corners to overhang
    if (inBox) {
      if (asphaltHits >= 3) offRoad = true;
    } else if (asphaltHits >= 1) {
      offRoad = true;
    }
    const fc = footprintClearance(x, y, heading, conesList);
    if (fc.hit || fc.minGap < 0.12) hit = true; // tracking margin under pure pursuit
    if (fc.minGap < minGap) minGap = fc.minGap;
    if (fc.minGap < CLEAR_SOFT) costClear += (CLEAR_SOFT - fc.minGap) * (CLEAR_SOFT - fc.minGap);

    if (s >= REF.sExit && Math.abs(d) > 0.6 && u > S * 0.85) offRoad = true;

    maxAbsD = Math.max(maxAbsD, Math.abs(d));
    costD += d * d * ds;
    costK += kappa * kappa * ds;
    if (prevKappa != null) costDk += ((kappa - prevKappa) / ds) ** 2 * ds;
    prevKappa = kappa;
    pts.push({ s, d, dp, x, y, heading, kappa });
  }

  const feasible = !hit && !offRoad && !badKappa && pts.length > 2;
  let hyst = 0;
  if (lastPath && lastPath.pts && lastPath.pts.length && pts.length) {
    const n = Math.min(lastPath.pts.length, pts.length);
    for (let i = 0; i < n; i += 2) {
      const dd = pts[i].d - lastPath.pts[Math.min(i, lastPath.pts.length - 1)].d;
      hyst += dd * dd;
    }
    hyst *= 0.15;
  }
  const human = 1 / (1 + maxAbsD * 0.35 + Math.abs(d1) * 0.25);
  const softCost = costD * 0.08 + costK * 12 + costDk * 4 + costClear * 8 + hyst + (1 - human) * 6;
  return {
    d1, S, pts, feasible, softCost, minGap, maxAbsD, human,
    comfortRaw: costK * 12 + costDk * 4,
  };
}

function planLattice(state, conesList, lastPath, conflictS) {
  const s = state.s, d = state.d, dp = state.dp, dpp = state.dpp;
  const candidates = [];
  let total = 0, feasibleCount = 0;
  // Ensure at least one horizon reaches past a known conflict
  let horizons = HORIZONS.slice();
  if (conflictS != null) {
    const need = Math.min(REF.length - s, Math.max(15, conflictS - s + 8));
    if (!horizons.some(h => h >= need - 0.5)) horizons = horizons.concat([need]);
  }
  for (const S of horizons) {
    if (S < 2) continue;
    if (s + S > REF.length + 5) continue;
    for (const d1 of OFFSETS) {
      total++;
      const cand = evaluateCandidate(d, dp, dpp, d1, S, s, conesList, lastPath);
      if (!cand) continue;
      candidates.push(cand);
      if (cand.feasible) feasibleCount++;
    }
  }
  for (const S of horizons) {
    if (S < 2) continue;
    total++;
    const cand = evaluateCandidate(d, dp, dpp, 0, S, s, conesList, lastPath);
    if (cand) {
      cand.returnToRef = true;
      candidates.push(cand);
      if (cand.feasible) feasibleCount++;
    }
  }
  const feasible = candidates.filter(c => c.feasible);
  const covers = (c) => {
    if (conflictS == null) return true;
    const last = c.pts[c.pts.length - 1];
    return last && last.s >= conflictS + 2;
  };
  const gentle = feasible.filter(c => Math.abs(c.d1) <= 2.5 && covers(c))
    .sort((a, b) => a.softCost - b.softCost);
  const assertive = feasible.filter(covers).sort((a, b) => a.softCost - b.softCost);
  // Fallback: if nothing covers conflict yet, keep nearest-term feasible for display
  return {
    candidates,
    feasible,
    bestGentle: gentle[0] || null,
    bestAssert: assertive[0] || (feasible.sort((a,b)=>a.softCost-b.softCost)[0] || null),
    feasibility: total ? feasibleCount / total : 0,
  };
}

const car = { x: LANE_OFF, y: 0, heading: Math.PI / 2, speed: 0, steer: 0 };
const cones = [];
const planner = {
  policy: 'FOLLOW',
  meters: {
    blockage: 0, clearance: 1, confidence: 1, patience: 0,
    assertiveness: 0, comfort: 1, feasibility: 1, progress: 0,
  },
  waitElapsed: 0,
  patienceBudget: 0.4,
  clearTimer: 0,
  path: null,
  lastPath: null,
  lattice: null,
  vTarget: V_CRUISE,
  stopS: null,
  commitSticky: false,
  avoidUntilS: 0,
  avoidSide: 0,
  avoidClearTime: 0,
};

let playing = true;
let showLattice = false;
let planAccum = 0;

function resetCar() {
  const yStart = -(HALF_BOX + APPROACH);
  car.x = LANE_OFF;
  car.y = yStart + 0.75 * APPROACH;
  car.heading = Math.PI / 2;
  car.speed = V_CRUISE * 0.6;
  car.steer = 0;
  planner.waitElapsed = 0;
  planner.clearTimer = 0;
  planner.policy = 'FOLLOW';
  planner.path = null;
  planner.lastPath = null;
  planner.commitSticky = false;
  planner.avoidUntilS = 0;
  planner.avoidSide = 0;
  planner.avoidClearTime = 0;
}

function makeRefPath(s0) {
  const pts = [];
  for (let s = s0; s <= Math.min(REF.length, s0 + 40); s += 0.5) {
    const p = sampleRef(s);
    pts.push({ s, d: 0, dp: 0, x: p.x, y: p.y, heading: Math.atan2(p.ty, p.tx), kappa: p.kappa });
  }
  return { d1: 0, S: 40, pts, feasible: true, softCost: 0, minGap: 10, maxAbsD: 0, human: 1, comfortRaw: 0 };
}

/** Last-resort Auto-CL: offset around nearest cone and rejoin reference. */
function buildEmergencyDetour(s0, conesList) {
  if (!conesList.length) return makeRefPath(s0);
  // Find nearest cone along reference ahead
  let best = null, bestDist = Infinity, bestS = s0;
  for (let s = s0; s <= Math.min(REF.length, s0 + 50); s += 0.5) {
    const p = sampleRef(s);
    for (const c of conesList) {
      const d = hypot(c.x - p.x, c.y - p.y);
      if (d < bestDist) { bestDist = d; best = c; bestS = s; }
    }
  }
  if (!best || bestDist > 12) return makeRefPath(s0);

  const at = sampleRef(bestS);
  const lat = (best.x - at.x) * at.nx + (best.y - at.y) * at.ny;
  // Steer to the free side with room for ego half-width + cone + margin
  const side = lat >= 0 ? -1 : 1;
  const offset = side * clamp(Math.abs(lat) + CAR_WIDTH * 0.55 + CONE_R + 0.4, 1.2, 5.5);
  const sStart = s0;
  const sPeak = clamp(bestS, s0 + 2, REF.length - 2);
  const sEnd = Math.min(REF.length, Math.max(sPeak + 10, s0 + 18));
  const S = sEnd - sStart;
  const coeffs = quinticCoeffs(0, 0, 0, 0, S); // placeholder; build piecewise samples instead
  const pts = [];
  let minGap = 10;
  for (let s = sStart; s <= sEnd + 1e-6; s += 0.4) {
    const u = (s - sStart) / Math.max(S, 1e-3);
    // Smooth bump: rise to offset at peak, settle back to 0
    const tPeak = clamp((sPeak - sStart) / Math.max(S, 1e-3), 0.15, 0.7);
    let d;
    if (u <= tPeak) {
      const t = u / tPeak;
      d = offset * (3 * t * t - 2 * t * t * t);
    } else {
      const t = (u - tPeak) / Math.max(1e-3, 1 - tPeak);
      d = offset * (1 - (3 * t * t - 2 * t * t * t));
    }
    const p = sampleRef(s);
    const x = p.x + p.nx * d;
    const y = p.y + p.ny * d;
    const heading = Math.atan2(p.ty, p.tx);
    const fc = footprintClearance(x, y, heading, conesList);
    if (fc.minGap < minGap) minGap = fc.minGap;
    pts.push({ s, d, dp: 0, x, y, heading, kappa: p.kappa });
  }
  // If still hitting, try the other side harder
  if (minGap < 0.1) {
    const offset2 = -offset * 1.15;
    pts.length = 0;
    minGap = 10;
    for (let s = sStart; s <= sEnd + 1e-6; s += 0.4) {
      const u = (s - sStart) / Math.max(S, 1e-3);
      const tPeak = clamp((sPeak - sStart) / Math.max(S, 1e-3), 0.15, 0.7);
      let d;
      if (u <= tPeak) {
        const t = u / tPeak;
        d = offset2 * (3 * t * t - 2 * t * t * t);
      } else {
        const t = (u - tPeak) / Math.max(1e-3, 1 - tPeak);
        d = offset2 * (1 - (3 * t * t - 2 * t * t * t));
      }
      const p = sampleRef(s);
      const x = p.x + p.nx * d;
      const y = p.y + p.ny * d;
      const heading = Math.atan2(p.ty, p.tx);
      const fc = footprintClearance(x, y, heading, conesList);
      if (fc.minGap < minGap) minGap = fc.minGap;
      pts.push({ s, d, dp: 0, x, y, heading, kappa: p.kappa });
    }
  }
  const maxAbsD = pts.reduce((m, p) => Math.max(m, Math.abs(p.d)), 0);
  return {
    d1: 0, S, pts, feasible: minGap > 0.05, softCost: 20 + maxAbsD,
    minGap, maxAbsD, human: 0.2, comfortRaw: 8, emergency: true,
  };
}


function updateMeters(frenet, lattice, corridor) {
  const m = planner.meters;
  m.blockage = corridor.blockage;
  m.feasibility = lattice.feasibility;
  // Clearance for meters prefers the best dodge we actually have, not only
  // the blocked reference corridor (a hit on nominal is why we plan).
  let clearM = corridor.clearance;
  if (!cones.length) clearM = 1;
  if (lattice.bestGentle) clearM = Math.max(clearM, clamp(lattice.bestGentle.minGap / 4, 0, 1));
  else if (lattice.bestAssert) clearM = Math.max(clearM, clamp(lattice.bestAssert.minGap / 4, 0, 1) * 0.7);
  m.clearance = clearM;
  let conf;
  if (m.blockage < 0.02 && corridor.minGap > 1.5) {
    conf = 1;
  } else {
    const feasTerm = clamp(0.55 + 0.45 * m.feasibility, 0, 1);
    conf = clamp(1 - 1.4 * m.blockage, 0, 1) * clamp(clearM, 0, 1) * feasTerm;
    // Easy dodge: mild blockage + gentle candidate => stay confident
    if (m.blockage < 0.3 && lattice.bestGentle && lattice.bestGentle.minGap > 0.2) {
      conf = Math.max(conf, 0.75);
    }
  }
  m.confidence = clamp(conf, 0, 1);
  m.patience = clamp(0.15 + 0.85 * m.blockage - 0.55 * m.confidence, 0, 1);
  planner.patienceBudget = 0.4 + 2.0 * m.patience;
  m.assertiveness = clamp(planner.waitElapsed / Math.max(0.05, planner.patienceBudget), 0, 1);
  const best = lattice.bestGentle || lattice.bestAssert;
  if (best) m.comfort = 1 - clamp(best.comfortRaw / 40, 0, 1);
  else m.comfort = m.feasibility > 0 ? 0.4 : 0;
  m.progress = clamp(car.speed / V_CRUISE, 0, 1) * (1 - 0.5 * clamp(planner.waitElapsed / 3, 0, 1));
  if (frenet.s > REF.length - 5) m.progress = 1;
}

function pathClearsConflict(path, conflictS, sNow) {
  if (!path || !path.pts || !path.pts.length) return false;
  if (!(path.minGap > 0.05)) return false;
  if (conflictS == null) return true;
  // Already past the conflict station — path does not need to "reach" it
  if (sNow != null && sNow >= conflictS - 0.5) return true;
  const last = path.pts[path.pts.length - 1];
  return last.s >= conflictS + 1.0;
}


function pathSide(path) {
  if (!path || !path.pts || !path.pts.length) return 0;
  let peak = 0;
  for (const p of path.pts) {
    if (Math.abs(p.d) > Math.abs(peak)) peak = p.d;
  }
  if (Math.abs(peak) < 0.25 && path.d1 != null) peak = path.d1;
  return peak >= 0 ? 1 : -1;
}

function pickSameSideDodge(lattice, side, emergencyPath) {
  const pool = [];
  if (lattice.feasible && lattice.feasible.length) {
    for (const c of lattice.feasible) {
      if (c.minGap <= 0.1) continue;
      const s = pathSide(c);
      if (!side || s === side || Math.abs(c.d1) < 0.4) pool.push(c);
    }
  }
  pool.sort((a, b) => a.softCost - b.softCost);
  if (pool.length) {
    // Prefer non-zero offset matching side
    const offset = pool.find(c => pathSide(c) === side && Math.abs(c.d1) >= 0.6);
    return offset || pool[0];
  }
  if (emergencyPath && emergencyPath.minGap > 0.05) return emergencyPath;
  return null;
}

function activateAvoid(path, corridor, fr, policy, vScale) {
  const side = pathSide(path) || planner.avoidSide || 1;
  planner.commitSticky = true;
  planner.avoidSide = side;
  const conflict = corridor.conflictS != null ? corridor.conflictS : fr.s + 8;
  // Hold avoidance at least past the obstacle + settling distance
  planner.avoidUntilS = Math.max(planner.avoidUntilS, conflict + 10, fr.s + 12);
  planner.avoidClearTime = 0;
  planner.waitElapsed = 0;
  return { policy, path, vScale, sticky: true };
}
function choosePolicy(corridor, lattice) {
  const m = planner.meters;
  const fr = projectFrenet(car.x, car.y);
  const hasGentle = !!lattice.bestGentle;
  const hasAssert = !!lattice.bestAssert;
  const noCones = !cones.length;
  const trulyClear = noCones || (m.blockage < 0.03 && corridor.minGap > 0.8);

  if (trulyClear) planner.avoidClearTime += 1 / PLAN_HZ;
  else planner.avoidClearTime = 0;

  const escape = hasAssert && lattice.bestAssert.minGap > 0.1;
  const emergency = buildEmergencyDetour(fr.s, cones);
  const mild = hasGentle ? lattice.bestGentle
    : (hasAssert && Math.abs(lattice.bestAssert.d1) <= 3.5 ? lattice.bestAssert : null);

  // ── Sticky avoidance: do NOT snap back to reference mid-maneuver ──
  if (planner.commitSticky) {
    const pastHold = fr.s >= planner.avoidUntilS;
    const settled = trulyClear && planner.avoidClearTime >= 0.9;
    if (!pastHold || !settled) {
      // Keep dodging on the same side; refresh path from current pose
      const dodge = pickSameSideDodge(lattice, planner.avoidSide, emergency);
      if (dodge) {
        // Extend hold if conflict still ahead
        if (corridor.conflictS != null) {
          planner.avoidUntilS = Math.max(planner.avoidUntilS, corridor.conflictS + 10);
        }
        const pol = m.blockage <= 0.3 ? 'NUDGE' : (m.blockage < 0.55 ? 'SHIFT' : 'COMMIT');
        return { policy: pol, path: dodge, vScale: pol === 'NUDGE' ? 0.85 : 0.55, sticky: true };
      }
      // Lattice empty — keep previous path if it still has length ahead
      if (planner.path && planner.path.pts && planner.path.pts.length) {
        const last = planner.path.pts[planner.path.pts.length - 1];
        if (last.s > fr.s + 2) {
          return { policy: 'COMMIT', path: planner.path, vScale: 0.5, sticky: true };
        }
      }
      if (emergency && emergency.minGap > 0.05) {
        return activateAvoid(emergency, corridor, fr, 'COMMIT', 0.5);
      }
    } else {
      // One clean release: blend home from current lateral offset
      planner.commitSticky = false;
      planner.avoidSide = 0;
      planner.avoidUntilS = 0;
      planner.avoidClearTime = 0;
      planner.waitElapsed = 0;
      const home = lattice.bestGentle && Math.abs(lattice.bestGentle.d1) < 0.5
        ? lattice.bestGentle
        : (evaluateCandidate(fr.d, Math.tan(angDiff(car.heading, fr.heading)), 0, 0, Math.min(25, REF.length - fr.s), fr.s, cones, planner.lastPath)
          || makeRefPath(fr.s));
      return { policy: 'FOLLOW', path: home, vScale: 1 };
    }
  }

  // Clear and not in a maneuver — follow reference
  if (trulyClear || (noCones && m.blockage < 0.05)) {
    planner.waitElapsed = 0;
    planner.commitSticky = false;
    return { policy: 'FOLLOW', path: makeRefPath(fr.s), vScale: 1 };
  }

  // Start avoidance — lock sticky so we don't flicker back
  if (mild && mild.minGap > 0.12) {
    const pol = m.blockage <= 0.3 ? 'NUDGE' : 'SHIFT';
    const vScale = pol === 'NUDGE'
      ? Math.max(0.8, 0.4 + 0.6 * m.confidence)
      : 0.4 + 0.55 * Math.max(0.25, m.confidence);
    return activateAvoid(mild, corridor, fr, pol, vScale);
  }

  const dodge = escape ? lattice.bestAssert
    : (hasGentle ? lattice.bestGentle
    : (emergency && emergency.minGap > 0.05 ? emergency : null));

  if (dodge) {
    const close = corridor.conflictS != null && (corridor.conflictS - fr.s) < 6;
    if (close && planner.waitElapsed < 0.35 && car.speed > 1.5) {
      const stopS = corridor.conflictS - CAR_LENGTH * 0.5;
      return { policy: 'YIELD', path: dodge, vScale: 0.15, stopS, wait: true };
    }
    return activateAvoid(dodge, corridor, fr, 'COMMIT', 0.5);
  }

  if (planner.waitElapsed < 0.6) {
    const stopS = corridor.conflictS != null ? corridor.conflictS - CAR_LENGTH * 0.55 : fr.s + 1;
    return { policy: 'YIELD', path: makeRefPath(fr.s), vScale: 0, stopS, wait: true };
  }

  return activateAvoid(emergency || makeRefPath(fr.s), corridor, fr, 'COMMIT', 0.45);
}

function replan() {
  const fr = projectFrenet(car.x, car.y);
  const dp = Math.tan(angDiff(car.heading, fr.heading));
  const state = { s: fr.s, d: fr.d, dp, dpp: 0 };
  const corridor = measureCorridor(fr.s, cones);
  const lattice = planLattice(state, cones, planner.lastPath, corridor.conflictS);
  planner.lattice = lattice;
  updateMeters(fr, lattice, corridor);
  const choice = choosePolicy(corridor, lattice);
  planner.policy = choice.policy;
  if (choice.wait) planner.waitElapsed += 1 / PLAN_HZ;
  else if (choice.policy !== 'COMMIT') planner.waitElapsed = 0;

  if (choice.path) {
    planner.path = choice.path;
    planner.lastPath = choice.path;
  }
  if (choice.policy === 'YIELD') {
    let stopS = choice.stopS;
    if (stopS == null && corridor.conflictS != null) stopS = corridor.conflictS - CAR_LENGTH * 0.55;
    if (stopS == null) stopS = fr.s + 1;
    if (stopS < fr.s + 0.4) stopS = fr.s + 0.4;
    planner.stopS = stopS;
  } else {
    planner.stopS = null;
  }
  if (choice.sticky) planner.commitSticky = true;

  let v = V_CRUISE * (0.35 + 0.65 * Math.max(0.15, planner.meters.confidence))
    * (1 - 0.45 * Math.max(0, planner.meters.blockage - 0.2));
  if (choice.policy === 'NUDGE') v = Math.max(v, V_CRUISE * 0.8);
  if (choice.policy === 'YIELD') v = Math.min(v, V_CRUISE * (choice.vScale || 0));
  if (choice.policy === 'HOLD') v = 0; // unused — policy no longer ends in HOLD
  if (choice.policy === 'SHIFT') v = V_CRUISE * choice.vScale;
  if (choice.policy === 'COMMIT') v = Math.max(V_CRUISE * 0.35, V_CRUISE * choice.vScale);
  if (choice.policy === 'FOLLOW') v = V_CRUISE;
  // Never freeze completely while a path exists past an obstruction
  if (choice.policy === 'COMMIT' || choice.policy === 'NUDGE' || choice.policy === 'SHIFT') {
    v = Math.max(v, 2.0);
  }
  if (planner.path && planner.path.pts) {
    let maxK = 0;
    const frNow = projectFrenet(car.x, car.y);
    for (const p of planner.path.pts) {
      if (p.s > frNow.s + 18) break;
      if (p.s < frNow.s - 1) continue;
      maxK = Math.max(maxK, Math.abs(p.kappa || 0));
    }
    if (maxK > 1e-3) v = Math.min(v, Math.sqrt(2.5 / maxK));
  }
  planner.vTarget = Math.max(0, v);
  updateHud();
}

function samplePathAhead(path, fromX, fromY, dist) {
  if (!path || !path.pts || !path.pts.length) return null;
  let best = 0, bestD = Infinity;
  for (let i = 0; i < path.pts.length; i++) {
    const p = path.pts[i];
    const d = (p.x - fromX) ** 2 + (p.y - fromY) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  let traveled = 0;
  let i = best;
  while (i < path.pts.length - 1 && traveled < dist) {
    const a = path.pts[i], b = path.pts[i + 1];
    traveled += hypot(b.x - a.x, b.y - a.y);
    i++;
  }
  return path.pts[Math.min(i, path.pts.length - 1)];
}

function integrate(dt) {
  if (!playing) return;
  let vTarget = planner.vTarget;
  if ((planner.policy === 'YIELD' || planner.policy === 'HOLD') && planner.stopS != null) {
    const fr = projectFrenet(car.x, car.y);
    const gap = planner.stopS - fr.s;
    if (gap < 12) {
      const stopV = Math.sqrt(Math.max(0, 2 * DECEL * Math.max(0, gap)));
      vTarget = Math.min(vTarget, stopV);
    }
  }
  if (car.speed < vTarget) car.speed = Math.min(vTarget, car.speed + ACCEL * dt);
  else car.speed = Math.max(vTarget, car.speed - DECEL * dt);
  if (vTarget <= 0.05) car.speed = Math.max(0, car.speed - DECEL * dt);

  const Ld = clamp(LOOKAHEAD_MIN + LOOKAHEAD_K * car.speed, LOOKAHEAD_MIN, LOOKAHEAD_MAX);
  const target = samplePathAhead(planner.path, car.x, car.y, Ld);
  if (target) {
    const dx = target.x - car.x;
    const dy = target.y - car.y;
    const localY = -Math.sin(car.heading) * dx + Math.cos(car.heading) * dy;
    const localX = Math.cos(car.heading) * dx + Math.sin(car.heading) * dy;
    const alpha = Math.atan2(localY, localX);
    const curv = 2 * Math.sin(alpha) / Math.max(Ld, 1);
    car.steer = clamp(Math.atan(curv * WHEELBASE), -MAX_STEER, MAX_STEER);
  }
  car.x += car.speed * Math.cos(car.heading) * dt;
  car.y += car.speed * Math.sin(car.heading) * dt;
  car.heading += (car.speed / WHEELBASE) * Math.tan(car.steer) * dt;

  const fr = projectFrenet(car.x, car.y);
  if (fr.s >= REF.length - 2) {
    car.speed = 0;
    planner.policy = 'DONE';
    planner.vTarget = 0;
  }
}

const canvas = document.getElementById('world');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, scale = 1, ox = 0, oy = 0;

function resize() {
  W = canvas.width = window.innerWidth * devicePixelRatio;
  H = canvas.height = window.innerHeight * devicePixelRatio;
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
  const worldSpan = (APPROACH + HALF_BOX) * 2 * 1.08;
  scale = Math.min(W, H) / worldSpan;
  ox = W / 2;
  oy = H / 2;
}
window.addEventListener('resize', resize);
resize();

function w2s(x, y) {
  return { x: ox + x * scale, y: oy - y * scale };
}

function drawRoad() {
  ctx.fillStyle = '#3a3f3d';
  for (const r of asphalt.roads) {
    const a = w2s(r.x, r.y + r.h);
    const b = w2s(r.x + r.w, r.y);
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([8, 10]);
  let p0 = w2s(0, -(HALF_BOX + APPROACH)), p1 = w2s(0, -HALF_BOX);
  ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  p0 = w2s(0, HALF_BOX); p1 = w2s(0, HALF_BOX + APPROACH);
  ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  p0 = w2s(-(HALF_BOX + APPROACH), 0); p1 = w2s(-HALF_BOX, 0);
  ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  p0 = w2s(HALF_BOX, 0); p1 = w2s(HALF_BOX + APPROACH, 0);
  ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 2;
  p0 = w2s(-ROAD_W / 2, -HALF_BOX); p1 = w2s(ROAD_W / 2, -HALF_BOX);
  ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
}

function drawPolyline(pts, color, width, dash) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  const a = w2s(pts[0].x, pts[0].y);
  ctx.moveTo(a.x, a.y);
  for (let i = 1; i < pts.length; i++) {
    const p = w2s(pts[i].x, pts[i].y);
    ctx.lineTo(p.x, p.y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash || []);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawReference() {
  drawPolyline(REF.samples.map(p => ({ x: p.x, y: p.y })), 'rgba(78,205,196,0.85)', 2, [6, 6]);
}
function drawPath(path, color, width) {
  if (!path || !path.pts) return;
  drawPolyline(path.pts, color, width, []);
}
function drawLattice() {
  if (!showLattice || !planner.lattice) return;
  for (const c of planner.lattice.candidates) {
    if (!c.pts) continue;
    drawPolyline(c.pts, c.feasible ? 'rgba(62,207,142,0.22)' : 'rgba(232,93,93,0.1)', 1, []);
  }
}
function drawCar() {
  const corners = egoCorners(car.x, car.y, car.heading);
  ctx.beginPath();
  const a = w2s(corners[0].x, corners[0].y);
  ctx.moveTo(a.x, a.y);
  for (let i = 1; i < 4; i++) {
    const p = w2s(corners[i].x, corners[i].y);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fillStyle = '#1f6feb';
  ctx.fill();
  ctx.strokeStyle = '#0b1f3a';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const o = w2s(car.x, car.y);
  const tip = w2s(car.x + Math.cos(car.heading) * 2.2, car.y + Math.sin(car.heading) * 2.2);
  ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(tip.x, tip.y);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(o.x, o.y, 3, 0, Math.PI * 2);
  ctx.fillStyle = '#fff'; ctx.fill();
}
function drawCones() {
  for (const c of cones) {
    const p = w2s(c.x, c.y);
    const r = CONE_R * scale;
    const fr = projectFrenet(c.x, c.y);
    const onPath = Math.abs(fr.d) < CAR_WIDTH / 2 + CONE_R;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(r, 3), 0, Math.PI * 2);
    ctx.fillStyle = onPath ? '#ff6b35' : '#f0b429';
    ctx.fill();
    ctx.strokeStyle = '#3a2010';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(r * 0.45, 1.5), 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
  }
}
function render() {
  ctx.clearRect(0, 0, W, H);
  drawRoad();
  drawReference();
  drawLattice();
  drawPath(planner.path, '#ff8c42', 3);
  drawCones();
  drawCar();
}

function updateHud() {
  const m = planner.meters;
  const map = {
    blockage: m.blockage,
    clearance: m.clearance,
    confidence: m.confidence,
    patience: planner.policy === 'YIELD'
      ? 1 - clamp(planner.waitElapsed / planner.patienceBudget, 0, 1)
      : m.patience,
    assertiveness: m.assertiveness,
    comfort: m.comfort,
    feasibility: m.feasibility,
    progress: m.progress,
  };
  for (const el of document.querySelectorAll('.meter')) {
    const key = el.dataset.key;
    const v = map[key] != null ? map[key] : 0;
    el.querySelector('.fill').style.width = (clamp(v, 0, 1) * 100) + '%';
    el.querySelector('.val').textContent = v.toFixed(2);
  }
  let label = planner.policy;
  if (planner.policy === 'YIELD') {
    label = 'YIELD ' + Math.max(0, planner.patienceBudget - planner.waitElapsed).toFixed(1) + 's';
  }
  const pol = document.getElementById('policyLabel');
  pol.textContent = label;
  const colors = {
    FOLLOW: '#3ecf8e', NUDGE: '#3ecf8e', SHIFT: '#5b9fd4',
    YIELD: '#f0b429', COMMIT: '#ff8c42', HOLD: '#e85d5d', DONE: '#8a948f',
  };
  pol.style.color = colors[planner.policy] || '#3ecf8e';
}

function screenToWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const sx = (clientX - rect.left) * devicePixelRatio;
  const sy = (clientY - rect.top) * devicePixelRatio;
  return { x: (sx - ox) / scale, y: (oy - sy) / scale };
}

canvas.addEventListener('click', (e) => {
  const w = screenToWorld(e.clientX, e.clientY);
  for (let i = cones.length - 1; i >= 0; i--) {
    if (hypot(cones[i].x - w.x, cones[i].y - w.y) < CONE_R * 2.5) {
      cones.splice(i, 1);
      replan();
      return;
    }
  }
  if (!pointOnAsphalt(w.x, w.y)) return;
  cones.push({ x: w.x, y: w.y });
  replan();
});

document.getElementById('btnPlay').addEventListener('click', () => {
  playing = !playing;
  const b = document.getElementById('btnPlay');
  b.textContent = playing ? 'Pause' : 'Play';
  b.classList.toggle('active', playing);
});
document.getElementById('btnReset').addEventListener('click', () => { resetCar(); replan(); });
document.getElementById('btnClear').addEventListener('click', () => {
  cones.length = 0; planner.waitElapsed = 0; replan();
});
document.getElementById('btnLattice').addEventListener('click', () => {
  showLattice = !showLattice;
  document.getElementById('btnLattice').classList.toggle('active', showLattice);
});

document.getElementById('preset').addEventListener('change', (e) => {
  const v = e.target.value;
  cones.length = 0;
  planner.waitElapsed = 0;
  resetCar();
  if (v === 'bump') {
    cones.push({ x: LANE_OFF + 1.15, y: -HALF_BOX - 8 });
  } else if (v === 'clip') {
    const mid = sampleRef((REF.sEnter + REF.sExit) * 0.5);
    cones.push({ x: mid.x + mid.nx * (-1.35), y: mid.y + mid.ny * (-1.35) });
  } else if (v === 'heavy') {
    const a = sampleRef(REF.sEnter + 4);
    const b = sampleRef(REF.sEnter + 8);
    const c = sampleRef(REF.sEnter + 12);
    cones.push({ x: a.x, y: a.y });
    cones.push({ x: b.x + b.nx * 0.3, y: b.y + b.ny * 0.3 });
    cones.push({ x: c.x - c.nx * 0.4, y: c.y - c.ny * 0.4 });
    cones.push({ x: b.x - b.nx * 1.2, y: b.y - b.ny * 1.2 });
  } else if (v === 'sealed') {
    for (let i = 0; i < 10; i++) {
      const p = sampleRef(REF.sEnter + 2 + i * 1.2);
      for (const lat of [-2.5, -1, 0, 1, 2.5]) {
        cones.push({ x: p.x + p.nx * lat, y: p.y + p.ny * lat });
      }
    }
  }
  e.target.value = '';
  replan();
});

resetCar();
replan();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  planAccum += dt;
  while (planAccum >= 1 / PLAN_HZ) {
    replan();
    planAccum -= 1 / PLAN_HZ;
  }
  integrate(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Expose for headless verify
window.__AUTO_CL__ = { car, cones, planner, REF, projectFrenet, resetCar, replan, sampleRef, LANE_OFF, HALF_BOX };
})();
