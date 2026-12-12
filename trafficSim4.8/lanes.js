// ================================================================
// lanes.js — MUTCD-style road skins (pavement + lane markings)
//
// Replaces the debug colored-centerline road paint with realistic
// asphalt + yellow/white markings, driven by the same lane-graph
// offsets cars already drive on (getLaneSpecs).
//
// Sections:
//   A — mid-block pavement + markings (overrides drawSegmentGeometryCanvas)
//   B — approach solid lane lines + limit/stop bar (after drawAllSegmentsCanvas)
//   C — seamless pavement + MUTCD markings at plain 2-road connectors
//       (same asphalt / edges / yellow center / white lane lines as mid-block;
//       yellow omitted on one-ways; unpaired lane-add/drop lines skipped)
//   D — 3+ way intersection asphalt (fillet polygon from intersection.html;
//       edges/borders match stub bed corners; no interior lane markings yet)
//
// Toggle: view-bar "Road skin" button (Realistic ↔ Debug). Default Realistic.
// Dead-end bulbs left alone for now.
// ================================================================

(function initRoadLaneSkins() {
  // NOTE: not 'use strict' — we reassign global draw* helpers the same way
  // items.js patches serializeCurrentMap (bare identifier = global binding).

  // ------------------------------------------------------------------
  // Constants (MUTCD Part 3B, scaled to world units ≈ meters)
  // ------------------------------------------------------------------
  // 1 world unit ≈ 1 m ≈ 3.28 ft. LANE_OFFSET (4) ≈ 13 ft lane centers.
  const FT = 0.3048;

  const SKIN = {
    asphalt: '#6a6e74',
    asphaltEdge: 'rgba(48, 52, 58, 0.55)',
    yellow: '#f1d145',
    white: '#f4f6f8',
    arrow: 'rgba(235, 238, 242, 0.55)',
    underAsphalt: null, // filled from UNDERPASS_BED when available
    underYellow: '#9a9aa0',
    underWhite: '#b0b4ba',
    underArrow: 'rgba(160, 164, 172, 0.35)',

    // Line widths (world units). MUTCD normal ≈ 4–6 in; stop ≈ 12–24 in.
    // Slightly thickened so they stay readable at typical zoom.
    lineW: 0.28,
    edgeW: 0.32,
    doubleGap: 0.38,
    stopW: 0.55,

    // Broken line: MUTCD 10 ft / 30 ft → ~1:3
    dashOn: 10 * FT,   // ≈ 3.05
    dashOff: 30 * FT,  // ≈ 9.14
    // Short dotted (lane addition / merge): 2 ft / 4 ft
    dotOn: 2 * FT,
    dotOff: 4 * FT,

    shoulder: 0.35,          // past outer half-lane for pavement edge
    approachZone: 14,        // solid lane lines before controlled stub
    stopBarInset: 0.15,      // pull bar slightly back from stub tip
    curveSamples: 18
  };

  function laneOffset() {
    return (typeof LANE_OFFSET === 'number') ? LANE_OFFSET : 4;
  }

  function ribbonHalf() {
    return laneOffset() * 0.5;
  }

  // ------------------------------------------------------------------
  // Toggle
  // ------------------------------------------------------------------
  let roadSkinRealistic = true;
  try {
    const saved = localStorage.getItem('trafficSim4_8_road_skin');
    if (saved === 'debug') roadSkinRealistic = false;
    if (saved === 'realistic') roadSkinRealistic = true;
  } catch (_) {}

  window.roadSkinRealistic = roadSkinRealistic;

  function setRoadSkinRealistic(on) {
    roadSkinRealistic = !!on;
    window.roadSkinRealistic = roadSkinRealistic;
    try {
      localStorage.setItem('trafficSim4_8_road_skin', roadSkinRealistic ? 'realistic' : 'debug');
    } catch (_) {}
    syncSkinToggleBtn();
    if (typeof invalidateWorldCache === 'function') invalidateWorldCache();
    if (typeof renderFrame === 'function') renderFrame();
  }

  function toggleRoadSkinMode() {
    setRoadSkinRealistic(!roadSkinRealistic);
  }
  window.toggleRoadSkinMode = toggleRoadSkinMode;

  function syncSkinToggleBtn() {
    const btn = document.getElementById('view-btn-road-skin');
    if (!btn) return;
    btn.classList.toggle('active', roadSkinRealistic);
    btn.classList.toggle('on', roadSkinRealistic);
    btn.setAttribute('aria-pressed', roadSkinRealistic ? 'true' : 'false');
    btn.title = roadSkinRealistic
      ? 'Road skin: Realistic (click for debug lane colors)'
      : 'Road skin: Debug (click for realistic MUTCD paint)';
    btn.setAttribute('data-tip', btn.title);
  }

  function injectSkinToggle() {
    const bar = document.querySelector('#view-bar .layer-row') || document.getElementById('view-bar');
    if (!bar || document.getElementById('view-btn-road-skin')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tog' + (roadSkinRealistic ? ' active on' : '');
    btn.id = 'view-btn-road-skin';
    btn.title = '';
    btn.setAttribute('data-tip', 'Road skin');
    btn.setAttribute('aria-label', 'Toggle road skin');
    btn.setAttribute('aria-pressed', roadSkinRealistic ? 'true' : 'false');
    btn.onclick = toggleRoadSkinMode;
    btn.innerHTML =
      '<span aria-hidden="true" style="display:block;width:18px;height:14px;position:relative">' +
      '<span style="position:absolute;left:1px;right:1px;top:1px;height:12px;border-radius:2px;background:#6a6e74;border:1px solid #4a4e54"></span>' +
      '<span style="position:absolute;left:8px;top:1px;width:2px;height:12px;background:#f1d145"></span>' +
      '<span style="position:absolute;left:2px;top:1px;width:1.5px;height:12px;background:#fff"></span>' +
      '<span style="position:absolute;right:2px;top:1px;width:1.5px;height:12px;background:#fff"></span>' +
      '</span>';
    const after = document.getElementById('view-btn-graph-color');
    if (after && after.nextSibling) bar.insertBefore(btn, after.nextSibling);
    else bar.appendChild(btn);
    syncSkinToggleBtn();
  }

  // ------------------------------------------------------------------
  // Geometry helpers
  // ------------------------------------------------------------------
  function bezierPoint(c, t) {
    const mt = 1 - t;
    return {
      x: mt * mt * mt * c.x1 + 3 * mt * mt * t * c.c1x + 3 * mt * t * t * c.c2x + t * t * t * c.x2,
      y: mt * mt * mt * c.y1 + 3 * mt * mt * t * c.c1y + 3 * mt * t * t * c.c2y + t * t * t * c.y2
    };
  }

  function bezierTangent(c, t) {
    const mt = 1 - t;
    const dx = 3 * mt * mt * (c.c1x - c.x1) + 6 * mt * t * (c.c2x - c.c1x) + 3 * t * t * (c.x2 - c.c2x);
    const dy = 3 * mt * mt * (c.c1y - c.y1) + 6 * mt * t * (c.c2y - c.c1y) + 3 * t * t * (c.y2 - c.c2y);
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  }

  function sampleBezier(curve, n) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = bezierPoint(curve, t);
      const tan = bezierTangent(curve, t);
      pts.push({ x: p.x, y: p.y, tx: tan.x, ty: tan.y, nx: -tan.y, ny: tan.x, t });
    }
    return pts;
  }

  function strokePolyline(c, pts, closed) {
    if (!pts || pts.length < 2) return;
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
    if (closed) c.closePath();
  }

  function strokeAlong(c, pts, style, width, dash) {
    if (!pts || pts.length < 2) return;
    c.save();
    c.strokeStyle = style;
    c.lineWidth = width;
    c.lineCap = 'butt';
    c.lineJoin = 'round';
    if (dash) c.setLineDash(dash);
    strokePolyline(c, pts, false);
    c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  // ------------------------------------------------------------------
  // Marking layout from lane specs
  // ------------------------------------------------------------------
  function layoutFromSpecs(specs, lanesIn, lanesOut) {
    const LO = laneOffset();
    const oneWay = (typeof isPureOneWay === 'function')
      ? isPureOneWay(lanesIn, lanesOut)
      : ((lanesIn === 0 && lanesOut > 0) || (lanesOut === 0 && lanesIn > 0));
    const total = specs.length;
    let maxAbs = 0;
    for (let i = 0; i < specs.length; i++) {
      const a = Math.abs(specs[i].offset);
      if (a > maxAbs) maxAbs = a;
    }
    const halfLane = LO * 0.5;
    const bedHalf = maxAbs + halfLane + SKIN.shoulder;

    // Center line offset: midpoint between last inbound and first outbound
    let centerOff = 0;
    if (!oneWay && lanesIn > 0 && lanesOut > 0) {
      const lastIn = specs[lanesIn - 1];
      const firstOut = specs[lanesIn];
      centerOff = (lastIn.offset + firstOut.offset) * 0.5;
    }

    const whiteLaneLines = [];
    for (let i = 0; i < specs.length - 1; i++) {
      const a = specs[i], b = specs[i + 1];
      if (a.forward !== b.forward) continue; // opposing — yellow owns this gap
      whiteLaneLines.push((a.offset + b.offset) * 0.5);
    }

    // Outer edges: left = min offset - halfLane, right = max + halfLane
    let minOff = Infinity, maxOff = -Infinity;
    for (let i = 0; i < specs.length; i++) {
      if (specs[i].offset < minOff) minOff = specs[i].offset;
      if (specs[i].offset > maxOff) maxOff = specs[i].offset;
    }
    if (!isFinite(minOff)) { minOff = -halfLane; maxOff = halfLane; }
    const leftEdge = minOff - halfLane;
    const rightEdge = maxOff + halfLane;

    // Yellow style
    let yellowStyle = 'none'; // none | broken | double
    if (!oneWay) {
      if (total <= 2) yellowStyle = 'broken';
      else yellowStyle = 'double';
    }

    // Asymmetric beds (merge accel) must use left/right edges, not ±bedHalf
    const bedLeft = leftEdge - SKIN.shoulder;
    const bedRight = rightEdge + SKIN.shoulder;
    return {
      oneWay, total, bedHalf, centerOff, whiteLaneLines,
      leftEdge, rightEdge, bedLeft, bedRight, yellowStyle, halfLane
    };
  }

  function palette(under) {
    if (under) {
      return {
        asphalt: (typeof UNDERPASS_BED === 'string') ? UNDERPASS_BED : 'rgba(70, 74, 84, 0.42)',
        edge: (typeof UNDERPASS_BED_EDGE === 'string') ? UNDERPASS_BED_EDGE : 'rgba(48, 52, 60, 0.28)',
        yellow: SKIN.underYellow,
        white: SKIN.underWhite,
        arrow: SKIN.underArrow,
        alpha: (typeof UNDERPASS_LANE_OPACITY === 'number') ? UNDERPASS_LANE_OPACITY : 0.28
      };
    }
    return {
      asphalt: SKIN.asphalt,
      edge: SKIN.asphaltEdge,
      yellow: SKIN.yellow,
      white: SKIN.white,
      arrow: SKIN.arrow,
      alpha: 1
    };
  }

  // ------------------------------------------------------------------
  // Merge helpers (accel flare / join clip)
  // ------------------------------------------------------------------
  function findSegById(segId) {
    if (segId == null || typeof segments === 'undefined' || !segments) return null;
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].id === segId) return segments[i];
    }
    return null;
  }

  function smoothstep01(t) {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
  }

  // Distance along an accel group from the merge join (M0) to a world point.
  function accelDistFromJoin(seg, px, py) {
    if (!seg || !seg.merge || seg.merge.role !== 'accel' || !seg.merge.gid) return 0;
    const gid = seg.merge.gid;
    let join = null;
    if (typeof nodes !== 'undefined' && nodes && typeof getMergeJunction === 'function') {
      nodes.forEach((_, key) => {
        if (join) return;
        const mj = getMergeJunction(key);
        if (mj && mj.accel && mj.accel.merge && mj.accel.merge.gid === gid) {
          const parts = String(key).split(',');
          join = { x: Number(parts[0]), y: Number(parts[1]) };
        }
      });
    }
    if (!join) return 0;
    // Walk accel chain from join, accumulate length until we cover (px,py)
    const group = segments.filter(s => s.merge && s.merge.gid === gid && s.merge.role === 'accel');
    if (!group.length) return Math.hypot(px - join.x, py - join.y);
    let cur = join;
    let acc = 0;
    const seen = new Set();
    for (let guard = 0; guard < group.length + 2; guard++) {
      const next = group.find(s => {
        if (seen.has(s.id)) return false;
        return (Math.hypot(s.startNode.x - cur.x, s.startNode.y - cur.y) < 0.05)
          || (Math.hypot(s.endNode.x - cur.x, s.endNode.y - cur.y) < 0.05);
      });
      if (!next) break;
      seen.add(next.id);
      const a = next.startNode, b = next.endNode;
      const fromStart = Math.hypot(a.x - cur.x, a.y - cur.y) < 0.05;
      const other = fromStart ? b : a;
      const ax = cur.x, ay = cur.y, bx = other.x, by = other.y;
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (len * len)));
      const onThis = Math.hypot(px - (ax + dx * t), py - (ay + dy * t)) < 1.25;
      if (onThis) return acc + t * len;
      acc += len;
      cur = { x: other.x, y: other.y };
    }
    return acc;
  }

  // MUTCD-style accel taper: full width until ~0.5A, then linear diagonal drop
  // to 0 (sharp corners at start/end of taper — not an S-curve ogee).
  function accelFlareFactor(distFromJoin, accelLen) {
    const A = Math.max(40, accelLen || 120);
    if (distFromJoin < A * 0.5) return 1;
    if (distFromJoin >= A) return 0;
    return 1 - (distFromJoin - A * 0.5) / (A * 0.5);
  }

  // Extra-lane width multiplier at a stub / chord end for accel segments.
  function accelExtraAtPoint(seg, px, py) {
    if (!seg || !seg.merge || seg.merge.role !== 'accel' || !seg.merge.add) return 1;
    const A = (typeof MERGE_ACCEL_LEN === 'number') ? MERGE_ACCEL_LEN : 120;
    return accelFlareFactor(accelDistFromJoin(seg, px, py), A);
  }

  // ------------------------------------------------------------------
  // Section A — mid-block skin
  // ------------------------------------------------------------------
  function paintSegmentSkin(c, x1, y1, x2, y2, lanesIn, lanesOut, laneAlpha, arrowAlpha, dash, segId) {
    const seg = findSegById(segId);
    // Plan: Section E paints the full ramp from the stored quadratic — never
    // mid-block chord rectangles (those cause jagged overlapping beds).
    if (seg && seg.merge && (seg.merge.role === 'ramp' || seg.merge.graphOnly)) return;

    let specs;
    if (seg && typeof getLaneSpecsFor === 'function') {
      specs = getLaneSpecsFor(seg);
    } else if (typeof getLaneSpecs === 'function') {
      specs = getLaneSpecs(lanesIn, lanesOut);
    } else {
      return;
    }
    const dx = x2 - x1, dy = y2 - y1;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.01 || !specs.length) return;

    const ux = dx / segLen, uy = dy / segLen;
    const perpX = -uy, perpY = ux;
    const under = !!dash;
    const pal = palette(under);
    const lay = layoutFromSpecs(specs, lanesIn, lanesOut);
    const alphaMul = (laneAlpha != null ? laneAlpha : 1) * (under ? 1 : 1);
    const lod = typeof getRoadLodLevel === 'function'
      ? getRoadLodLevel(typeof view !== 'undefined' ? view.scale : 1)
      : 2;

    let leftEdge0 = lay.leftEdge;
    let leftEdge1 = lay.leftEdge;
    let rightEdge0 = lay.rightEdge;
    let rightEdge1 = lay.rightEdge;
    let bedL0 = lay.bedLeft != null ? lay.bedLeft : -lay.bedHalf;
    let bedL1 = bedL0;
    let bedR0 = lay.bedRight != null ? lay.bedRight : lay.bedHalf;
    let bedR1 = bedR0;
    let accelSepOff = null;
    let isAccelPaint = false;
    const A = (typeof MERGE_ACCEL_LEN === 'number') ? MERGE_ACCEL_LEN : 120;
    if (seg && seg.merge && seg.merge.role === 'accel' && seg.merge.add && !under) {
      isAccelPaint = true;
      const side = seg.merge.side || 'right';
      // Accel separator = outermost same-direction white line
      if (side === 'right' && lay.whiteLaneLines.length) {
        accelSepOff = lay.whiteLaneLines[lay.whiteLaneLines.length - 1];
      } else if (side === 'left' && lay.whiteLaneLines.length) {
        accelSepOff = lay.whiteLaneLines[0];
      }
      // Per-end trapezoid: linear MUTCD taper (ex→0 at M1), not max/floor S-fade
      const ex0 = accelFlareFactor(accelDistFromJoin(seg, x1, y1), A);
      const ex1 = accelFlareFactor(accelDistFromJoin(seg, x2, y2), A);
      const LO = laneOffset();
      if (side === 'right') {
        const thruR = lay.rightEdge - LO;
        rightEdge0 = thruR + LO * ex0;
        rightEdge1 = thruR + LO * ex1;
        bedR0 = rightEdge0 + SKIN.shoulder;
        bedR1 = rightEdge1 + SKIN.shoulder;
      } else {
        const thruL = lay.leftEdge + LO;
        leftEdge0 = thruL - LO * ex0;
        leftEdge1 = thruL - LO * ex1;
        bedL0 = leftEdge0 - SKIN.shoulder;
        bedL1 = leftEdge1 - SKIN.shoulder;
      }
    }

    c.save();
    c.globalAlpha = Math.min(1, alphaMul);

    c.fillStyle = pal.asphalt;
    c.beginPath();
    c.moveTo(x1 + perpX * bedR0, y1 + perpY * bedR0);
    c.lineTo(x2 + perpX * bedR1, y2 + perpY * bedR1);
    c.lineTo(x2 + perpX * bedL1, y2 + perpY * bedL1);
    c.lineTo(x1 + perpX * bedL0, y1 + perpY * bedL0);
    c.closePath();
    c.fill();

    if (lod === 0) {
      c.restore();
      return;
    }

    // Accel: skip dark bed outline (reads as a double curb with white edge)
    if (!isAccelPaint) {
      c.strokeStyle = pal.edge;
      c.lineWidth = 0.8;
      c.lineCap = 'butt';
      c.lineJoin = 'miter';
      c.beginPath();
      c.moveTo(x1 + perpX * bedR0, y1 + perpY * bedR0);
      c.lineTo(x2 + perpX * bedR1, y2 + perpY * bedR1);
      c.stroke();
      c.beginPath();
      c.moveTo(x1 + perpX * bedL0, y1 + perpY * bedL0);
      c.lineTo(x2 + perpX * bedL1, y2 + perpY * bedL1);
      c.stroke();
    }

    function strokeOffsetEnds(off0, off1, color, width, dashArr) {
      const a = { x: x1 + perpX * off0, y: y1 + perpY * off0 };
      const b = { x: x2 + perpX * off1, y: y2 + perpY * off1 };
      c.save();
      c.strokeStyle = color;
      c.lineWidth = width;
      c.lineCap = 'butt';
      c.globalAlpha = Math.min(1, (under ? pal.alpha + 0.35 : 0.92) * alphaMul);
      if (dashArr) c.setLineDash(dashArr);
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
      c.setLineDash([]);
      c.restore();
    }
    function strokeOffset(off, color, width, dashArr) {
      strokeOffsetEnds(off, off, color, width, dashArr);
    }

    const broken = [SKIN.dashOn, SKIN.dashOff];
    const dotted = [SKIN.dotOn, SKIN.dotOff];

    if (lay.oneWay) {
      const outOnly = lanesIn === 0 && lanesOut > 0;
      if (outOnly) {
        strokeOffsetEnds(rightEdge0, rightEdge1, pal.yellow, SKIN.edgeW, null);
        strokeOffsetEnds(leftEdge0, leftEdge1, pal.white, SKIN.edgeW, null);
      } else {
        strokeOffsetEnds(leftEdge0, leftEdge1, pal.yellow, SKIN.edgeW, null);
        strokeOffsetEnds(rightEdge0, rightEdge1, pal.white, SKIN.edgeW, null);
      }
    } else {
      strokeOffsetEnds(leftEdge0, leftEdge1, pal.white, SKIN.edgeW, null);
      strokeOffsetEnds(rightEdge0, rightEdge1, pal.white, SKIN.edgeW, null);
    }

    if (lay.yellowStyle === 'broken') {
      if (lod >= 2) strokeOffset(lay.centerOff, pal.yellow, SKIN.lineW, broken);
      else strokeOffset(lay.centerOff, pal.yellow, SKIN.lineW, null);
    } else if (lay.yellowStyle === 'double') {
      const g = SKIN.doubleGap * 0.5;
      strokeOffset(lay.centerOff - g, pal.yellow, SKIN.lineW, null);
      strokeOffset(lay.centerOff + g, pal.yellow, SKIN.lineW, null);
    }

    if (lod >= 2) {
      for (let i = 0; i < lay.whiteLaneLines.length; i++) {
        const off = lay.whiteLaneLines[i];
        if (accelSepOff != null && Math.abs(off - accelSepOff) < 1e-6) {
          // Always dotted like demo / MUTCD optional dotted extension
          strokeOffset(off, pal.white, SKIN.lineW, dotted);
        } else {
          strokeOffset(off, pal.white, SKIN.lineW, broken);
        }
      }
    }

    c.restore();

    // Direction chevrons stay on debug skin only (drawLaneArrowsCanvas no-ops here).
  }

  // ------------------------------------------------------------------
  // Section B — approach solid lines + limit / stop bar
  // ------------------------------------------------------------------
  function approachIsControlled(nd, segId) {
    if (!nd) return false;
    const ctrl = nd.approachControls && nd.approachControls[segId];
    if (ctrl === 'stop' || ctrl === 'yield') return true;
    if (nd.signal && nd.signal.enabled) return true;
    return false;
  }

  function isPlainTwoWayConnector(nd) {
    if (!nd || nd.count !== 2) return false;
    if (nd.signal && nd.signal.enabled) return false;
    if (typeof junctionHasApproachControls === 'function' && junctionHasApproachControls(nd)) {
      return false;
    }
    // No stop/yield on any approach
    if (nd.approachControls) {
      const keys = Object.keys(nd.approachControls);
      for (let i = 0; i < keys.length; i++) {
        const v = nd.approachControls[keys[i]];
        if (v === 'stop' || v === 'yield') return false;
      }
    }
    return true;
  }

  function drawApproachLimitLinesCanvas(c) {
    if (!roadSkinRealistic) return;
    if (typeof segments === 'undefined' || !segments || !segments.length) return;
    if (typeof nodes === 'undefined' || !nodes) return;
    const lod = typeof getRoadLodLevel === 'function'
      ? getRoadLodLevel(typeof view !== 'undefined' ? view.scale : 1)
      : 2;
    if (lod < 1) return;
    const vp = (typeof _drawVp !== 'undefined' && _drawVp)
      || (typeof getWorldViewport === 'function' ? getWorldViewport(40) : null);

    const zone = SKIN.approachZone;
    const pal = palette(false);

    for (let si = 0; si < segments.length; si++) {
      const seg = segments[si];
      if (seg.underpasses && seg.underpasses.length) {
        // Skip underpass segments for approach bars (still painted mid-block by A)
        // Actually still paint if the end itself isn't under — keep simple: paint all.
      }
      const short = (typeof shortenSegment === 'function')
        ? shortenSegment(seg)
        : { x1: seg.startNode.x, y1: seg.startNode.y, x2: seg.endNode.x, y2: seg.endNode.y };
      if (typeof segIntersectsView === 'function'
          && !segIntersectsView(short.x1, short.y1, short.x2, short.y2, 20, vp)) {
        continue;
      }

      const dx = short.x2 - short.x1, dy = short.y2 - short.y1;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 0.5) continue;
      const ux = dx / segLen, uy = dy / segLen;
      const perpX = -uy, perpY = ux;

      const dirs = (typeof getRoadDirs === 'function')
        ? getRoadDirs(seg)
        : { lanesIn: seg.lanesIn || 0, lanesOut: seg.lanesOut || 0 };
      const specs = (typeof getLaneSpecs === 'function')
        ? getLaneSpecs(dirs.lanesIn, dirs.lanesOut)
        : [];
      if (!specs.length) continue;
      const lay = layoutFromSpecs(specs, dirs.lanesIn, dirs.lanesOut);

      // ends: 'start' and 'end' of the painted short segment
      const ends = [
        {
          which: 'start',
          nodeKey: (typeof getNodeKey === 'function')
            ? getNodeKey(seg.startNode.x, seg.startNode.y)
            : (seg.startNode.x + ',' + seg.startNode.y),
          stubX: short.x1, stubY: short.y1,
          // travel toward stub = opposite of start→end
          towardUx: -ux, towardUy: -uy,
          // lanes entering this node from this segment: travel toward start
          // type 'in' when isStart !== spec.forward → at start, in = !forward
          approaching: specs.filter(s => !s.forward)
        },
        {
          which: 'end',
          nodeKey: (typeof getNodeKey === 'function')
            ? getNodeKey(seg.endNode.x, seg.endNode.y)
            : (seg.endNode.x + ',' + seg.endNode.y),
          stubX: short.x2, stubY: short.y2,
          towardUx: ux, towardUy: uy,
          // at end node, in = forward
          approaching: specs.filter(s => s.forward)
        }
      ];

      for (let ei = 0; ei < ends.length; ei++) {
        const end = ends[ei];
        const nd = nodes.get(end.nodeKey);
        if (!approachIsControlled(nd, seg.id)) continue;
        // Merge join: no stop/yield bars or solid approach chrome
        if (typeof getMergeJunction === 'function' && getMergeJunction(end.nodeKey)) continue;
        // Skip plain 2-leg connectors (no bars there)
        if (isPlainTwoWayConnector(nd)) continue;
        // Need a real junction (count >= 2) or signed approach
        if (!nd || (nd.count < 2 && !(typeof isDeadEndTurnaround === 'function' && isDeadEndTurnaround(nd)))) {
          continue;
        }
        // Dead-end bulbs: no stop bar
        if (typeof isDeadEndTurnaround === 'function' && isDeadEndTurnaround(nd) && nd.count === 1) {
          continue;
        }

        const app = end.approaching;
        if (!app.length) continue;

        // Zone along segment: from stub back `zone` units along -toward
        const backX = -end.towardUx;
        const backY = -end.towardUy;
        const zLen = Math.min(zone, segLen * 0.45);
        const z0x = end.stubX + backX * zLen;
        const z0y = end.stubY + backY * zLen;
        const z1x = end.stubX - end.towardUx * SKIN.stopBarInset;
        const z1y = end.stubY - end.towardUy * SKIN.stopBarInset;

        // Solidify same-direction white lane lines in the approach zone
        const appLayWhite = [];
        for (let i = 0; i < app.length - 1; i++) {
          appLayWhite.push((app[i].offset + app[i + 1].offset) * 0.5);
        }

        c.save();
        c.strokeStyle = pal.white;
        c.lineWidth = SKIN.lineW;
        c.lineCap = 'butt';
        c.globalAlpha = 0.95;
        for (let i = 0; i < appLayWhite.length; i++) {
          const off = appLayWhite[i];
          c.beginPath();
          c.moveTo(z0x + perpX * off, z0y + perpY * off);
          c.lineTo(z1x + perpX * off, z1y + perpY * off);
          c.stroke();
        }

        // Solidify yellow if broken (2-lane approach often goes solid / double)
        if (lay.yellowStyle === 'broken' && !lay.oneWay) {
          c.strokeStyle = pal.yellow;
          // Paint double solid yellow through the approach zone
          const g = SKIN.doubleGap * 0.5;
          for (const goff of [-g, g]) {
            const off = lay.centerOff + goff;
            c.beginPath();
            c.moveTo(z0x + perpX * off, z0y + perpY * off);
            c.lineTo(z1x + perpX * off, z1y + perpY * off);
            c.stroke();
          }
        }

        // Limit / stop bar across approaching lanes only
        let minA = Infinity, maxA = -Infinity;
        for (let i = 0; i < app.length; i++) {
          const o = app[i].offset;
          if (o < minA) minA = o;
          if (o > maxA) maxA = o;
        }
        const half = ribbonHalf();
        const barLeft = minA - half;
        const barRight = maxA + half;
        // On one-way, span full bed; already covered by app = all specs

        c.strokeStyle = pal.white;
        c.lineWidth = SKIN.stopW;
        c.lineCap = 'butt';
        c.beginPath();
        c.moveTo(z1x + perpX * barLeft, z1y + perpY * barLeft);
        c.lineTo(z1x + perpX * barRight, z1y + perpY * barRight);
        c.stroke();
        c.restore();
      }
    }
  }

  // ------------------------------------------------------------------
  // Section C — seamless pavement + markings at plain 2-road connectors
  //
  // Same asphalt / outer edges / yellow center / white lane lines as
  // Section A, flowing along tangent-matched beziers between the two
  // roads' stub tips. Yellow is omitted when either side is one-way.
  // Lane-count changes only keep lines that exist on both sides.
  // ------------------------------------------------------------------

  // Reconstruct per-segment "direction away from this node" data, the same
  // way index4_8.html's calculateCurves does internally (kept local so
  // lanes.js does not depend on that closure).
  function computeNodeDirections(nd, nodeX, nodeY) {
    const dirs = [];
    (nd.segments || []).forEach(segment => {
      const isStart = segment.startNode.x === nodeX && segment.startNode.y === nodeY;
      const otherX = isStart ? segment.endNode.x : segment.startNode.x;
      const otherY = isStart ? segment.endNode.y : segment.startNode.y;
      const dx = otherX - nodeX, dy = otherY - nodeY;
      const length = Math.hypot(dx, dy);
      if (length === 0) return;
      const rd = (typeof getRoadDirs === 'function')
        ? getRoadDirs(segment)
        : { lanesIn: segment.lanesIn || 0, lanesOut: segment.lanesOut || 0 };
      dirs.push({
        segment, isStart,
        awayX: dx / length, awayY: dy / length,
        lanesIn: rd.lanesIn, lanesOut: rd.lanesOut
      });
    });
    return dirs;
  }

  function stubPointFor(dir) {
    const seg = dir.segment;
    const short = (typeof shortenSegment === 'function')
      ? shortenSegment(seg)
      : { x1: seg.startNode.x, y1: seg.startNode.y, x2: seg.endNode.x, y2: seg.endNode.y };
    return dir.isStart ? { x: short.x1, y: short.y1 } : { x: short.x2, y: short.y2 };
  }

  // Pavement + marking edge corners for one approach, in the segment's
  // OWN start->end frame (same frame Section A uses) so they line up
  // exactly with that road's already-painted bed and edge lines.
  //   bed*  = outer asphalt outline (±bedHalf, includes shoulder)
  //   mark* = MUTCD edge-line offsets (leftEdge / rightEdge)
  function directionEdgeInfo(dir) {
    const seg = dir.segment;
    const sdx = seg.endNode.x - seg.startNode.x, sdy = seg.endNode.y - seg.startNode.y;
    const slen = Math.hypot(sdx, sdy) || 1;
    const perpX = -sdy / slen, perpY = sdx / slen;
    const specs = (typeof getLaneSpecsFor === 'function' && dir.segment)
      ? getLaneSpecsFor(dir.segment)
      : ((typeof getLaneSpecs === 'function') ? getLaneSpecs(dir.lanesIn, dir.lanesOut) : []);
    if (!specs.length) return null;
    const lay = layoutFromSpecs(specs, dir.lanesIn, dir.lanesOut);
    const stub = stubPointFor(dir);
    function at(off) {
      return { x: stub.x + perpX * off, y: stub.y + perpY * off };
    }
    let leftEdge = lay.leftEdge;
    let rightEdge = lay.rightEdge;
    let bedL = lay.bedLeft != null ? lay.bedLeft : -lay.bedHalf;
    let bedR = lay.bedRight != null ? lay.bedRight : lay.bedHalf;
    // Match Section A accel trapezoid so M1 connector sees the flared (or zero) width
    if (seg && seg.merge && seg.merge.role === 'accel' && seg.merge.add) {
      const side = seg.merge.side || 'right';
      const ex = accelExtraAtPoint(seg, stub.x, stub.y);
      const LO = laneOffset();
      if (side === 'right') {
        const thruR = lay.rightEdge - LO;
        rightEdge = thruR + LO * ex;
        bedR = rightEdge + SKIN.shoulder;
      } else {
        const thruL = lay.leftEdge + LO;
        leftEdge = thruL - LO * ex;
        bedL = leftEdge - SKIN.shoulder;
      }
    }
    return {
      dir, lay, specs, at,
      bedA: at(bedL), bedB: at(bedR),
      markA: at(leftEdge), markB: at(rightEdge)
    };
  }

  // MUTCD edge colors for one approach (geometric leftEdge / rightEdge).
  function edgeColorsFor(info) {
    const lay = info.lay;
    const palW = 'white', palY = 'yellow';
    if (!lay.oneWay) return { left: palW, right: palW };
    const outOnly = info.dir.lanesIn === 0 && info.dir.lanesOut > 0;
    // Same mapping as Section A paintSegmentSkin.
    return outOnly
      ? { left: palW, right: palY }
      : { left: palY, right: palW };
  }

  function pairedEdgeColor(pal, aKey, bKey) {
    return (aKey === 'yellow' && bKey === 'yellow') ? pal.yellow : pal.white;
  }

  // Standard segment-segment crossing test (proper intersection only).
  function segmentsCross(p1, p2, p3, p4) {
    function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
    const d1 = cross(p3, p4, p1);
    const d2 = cross(p3, p4, p2);
    const d3 = cross(p1, p2, p3);
    const d4 = cross(p1, p2, p4);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
           ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }

  // Tangent-matched cubic bezier from corner A (pulling back into road A)
  // to corner B (continuing out into road B) — same construction as
  // buildLaneCurve, just applied to pavement edge / marking offsets.
  // softMul > 1 lengthens handles (used at merge taper M1 to ease the S-kink).
  function buildEdgeCurve(cornerA, awayA, cornerB, awayB, softMul) {
    const dist = Math.hypot(cornerB.x - cornerA.x, cornerB.y - cornerA.y);
    const stubR = (typeof STUB_R === 'number') ? STUB_R : 13;
    const mul = (softMul != null && softMul > 0) ? softMul : 1;
    const handle = Math.max(dist * 0.55, stubR * 0.4) * mul;
    return {
      x1: cornerA.x, y1: cornerA.y,
      c1x: cornerA.x - awayA.x * handle, c1y: cornerA.y - awayA.y * handle,
      c2x: cornerB.x - awayB.x * handle, c2y: cornerB.y - awayB.y * handle,
      x2: cornerB.x, y2: cornerB.y
    };
  }

  function sampleMarkingCurve(cornerA, awayA, cornerB, awayB, nSamp, softMul) {
    return sampleBezier(buildEdgeCurve(cornerA, awayA, cornerB, awayB, softMul), nSamp);
  }

  function isMergeTaperNode(nd) {
    // Legacy maps that still have a widened accel half → soften the drop.
    if (!nd || !nd.segments || nd.segments.length !== 2) return false;
    const a = nd.segments[0], b = nd.segments[1];
    const am = a && a.merge && a.merge.role === 'accel' && a.merge.add;
    const bm = b && b.merge && b.merge.role === 'accel' && b.merge.add;
    return (am && !bm) || (bm && !am);
  }

  // Map a lateral offset across the connector when edge pairing is flipped.
  function mapOffsetAcross(infoFrom, offFrom, infoTo, flipped) {
    const L0 = infoFrom.lay.bedLeft != null ? infoFrom.lay.bedLeft : -(infoFrom.lay.bedHalf || 1);
    const R0 = infoFrom.lay.bedRight != null ? infoFrom.lay.bedRight : (infoFrom.lay.bedHalf || 1);
    const L1 = infoTo.lay.bedLeft != null ? infoTo.lay.bedLeft : -(infoTo.lay.bedHalf || 1);
    const R1 = infoTo.lay.bedRight != null ? infoTo.lay.bedRight : (infoTo.lay.bedHalf || 1);
    const span0 = (R0 - L0) || 1;
    let u = (offFrom - L0) / span0;
    if (flipped) u = 1 - u;
    return L1 + u * ((R1 - L1) || 1);
  }

  function strokeAlongAlpha(c, pts, style, width, dash, alpha) {
    if (!pts || pts.length < 2) return;
    c.save();
    c.globalAlpha = alpha;
    c.strokeStyle = style;
    c.lineWidth = width;
    c.lineCap = 'butt';
    c.lineJoin = 'round';
    if (dash) c.setLineDash(dash);
    strokePolyline(c, pts, false);
    c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  // Same asphalt gray + opacity as Section A. Only the two long sides are
  // edged (not the stub tips).
  function fillBetweenCurves(c, ptsLeft, ptsRight, pal) {
    if (!ptsLeft.length || !ptsRight.length) return;
    const roadAlpha = (typeof ROAD_LANE_OPACITY === 'number') ? ROAD_LANE_OPACITY : 1;
    c.save();
    c.globalAlpha = Math.min(1, roadAlpha);
    c.fillStyle = pal.asphalt;
    c.beginPath();
    c.moveTo(ptsLeft[0].x, ptsLeft[0].y);
    for (let i = 1; i < ptsLeft.length; i++) c.lineTo(ptsLeft[i].x, ptsLeft[i].y);
    for (let i = ptsRight.length - 1; i >= 0; i--) c.lineTo(ptsRight[i].x, ptsRight[i].y);
    c.closePath();
    c.fill();
    c.strokeStyle = pal.edge;
    c.lineWidth = 0.8;
    c.lineCap = 'butt';
    c.lineJoin = 'miter';
    c.beginPath();
    c.moveTo(ptsLeft[0].x, ptsLeft[0].y);
    for (let i = 1; i < ptsLeft.length; i++) c.lineTo(ptsLeft[i].x, ptsLeft[i].y);
    c.stroke();
    c.beginPath();
    c.moveTo(ptsRight[0].x, ptsRight[0].y);
    for (let i = 1; i < ptsRight.length; i++) c.lineTo(ptsRight[i].x, ptsRight[i].y);
    c.stroke();
    c.restore();
  }

  function drawLaneTransitionsCanvas(c) {
    if (!roadSkinRealistic) return;
    if (typeof nodes === 'undefined' || !nodes) return;
    const lod = typeof getRoadLodLevel === 'function'
      ? getRoadLodLevel(typeof view !== 'undefined' ? view.scale : 1)
      : 2;
    if (lod < 1) return;
    const vp = (typeof _drawVp !== 'undefined' && _drawVp)
      || (typeof getWorldViewport === 'function' ? getWorldViewport(40) : null);

    const pal = palette(false);
    const nSamp = SKIN.curveSamples;
    const roadAlpha = (typeof ROAD_LANE_OPACITY === 'number') ? ROAD_LANE_OPACITY : 1;
    const markAlpha = Math.min(1, roadAlpha * 0.92);
    const broken = [SKIN.dashOn, SKIN.dashOff];

    nodes.forEach((nd, nodeKey) => {
      if (!isPlainTwoWayConnector(nd)) return;
      if (!nd.segments || nd.segments.length !== 2) return;

      const parts = String(nodeKey).split(',');
      const nodeX = Number(parts[0]), nodeY = Number(parts[1]);
      if (typeof pointInView === 'function' && !pointInView(nodeX, nodeY, vp, 40)) return;
      const dirs = computeNodeDirections(nd, nodeX, nodeY);
      if (dirs.length !== 2) return;

      const infoA = directionEdgeInfo(dirs[0]);
      const infoB = directionEdgeInfo(dirs[1]);
      if (!infoA || !infoB) return;

      const awayA = { x: infoA.dir.awayX, y: infoA.dir.awayY };
      const awayB = { x: infoB.dir.awayX, y: infoB.dir.awayY };
      const layA = infoA.lay, layB = infoB.lay;

      // Pair by marking-edge corners (same lateral frame as Section A lines);
      // apply the same pairing to the wider asphalt bed corners.
      const crossed = segmentsCross(infoA.markA, infoB.markA, infoA.markB, infoB.markB);
      const bedLeft = crossed
        ? { a: infoA.bedA, b: infoB.bedB }
        : { a: infoA.bedA, b: infoB.bedA };
      const bedRight = crossed
        ? { a: infoA.bedB, b: infoB.bedA }
        : { a: infoA.bedB, b: infoB.bedB };
      const markLeft = crossed
        ? { a: infoA.markA, b: infoB.markB }
        : { a: infoA.markA, b: infoB.markA };
      const markRight = crossed
        ? { a: infoA.markB, b: infoB.markA }
        : { a: infoA.markB, b: infoB.markB };

      // Merge taper M1: softMul=1 (not 1.85) so outer curb reads as a
      // MUTCD straight diagonal drop once flared stubs meet at ex→0.
      const softMul = 1;
      const bedPtsL = sampleMarkingCurve(bedLeft.a, awayA, bedLeft.b, awayB, nSamp, softMul);
      const bedPtsR = sampleMarkingCurve(bedRight.a, awayA, bedRight.b, awayB, nSamp, softMul);
      fillBetweenCurves(c, bedPtsL, bedPtsR, pal);

      // Outer MUTCD edges (white, or yellow on one-way driver-left when both ends agree)
      const colA = edgeColorsFor(infoA);
      const colB = edgeColorsFor(infoB);
      const leftCol = pairedEdgeColor(
        pal,
        colA.left,
        crossed ? colB.right : colB.left
      );
      const rightCol = pairedEdgeColor(
        pal,
        colA.right,
        crossed ? colB.left : colB.right
      );
      strokeAlongAlpha(
        c, sampleMarkingCurve(markLeft.a, awayA, markLeft.b, awayB, nSamp, softMul),
        leftCol, SKIN.edgeW, null, markAlpha
      );
      strokeAlongAlpha(
        c, sampleMarkingCurve(markRight.a, awayA, markRight.b, awayB, nSamp, softMul),
        rightCol, SKIN.edgeW, null, markAlpha
      );

      // Center yellow — only when BOTH approaches are two-way (one-ways have none)
      if (layA.yellowStyle !== 'none' && layB.yellowStyle !== 'none') {
        const yA = infoA.at(layA.centerOff);
        const yB = infoB.at(layB.centerOff);
        const yPts = sampleMarkingCurve(yA, awayA, yB, awayB, nSamp, softMul);
        // Prefer double solid if either side is multi-lane two-way
        const useDouble = layA.yellowStyle === 'double' || layB.yellowStyle === 'double';
        if (useDouble) {
          // Offset double lines along the local normal of the center curve
          const g = SKIN.doubleGap * 0.5;
          const left = yPts.map(p => ({ x: p.x + p.nx * g, y: p.y + p.ny * g }));
          const right = yPts.map(p => ({ x: p.x - p.nx * g, y: p.y - p.ny * g }));
          strokeAlongAlpha(c, left, pal.yellow, SKIN.lineW, null, markAlpha);
          strokeAlongAlpha(c, right, pal.yellow, SKIN.lineW, null, markAlpha);
        } else {
          strokeAlongAlpha(c, yPts, pal.yellow, SKIN.lineW, broken, markAlpha);
        }
      }

      // Same-direction white lane lines — pair by sorted offset; extras (lane
      // add/drop) are skipped so we don't invent lines the other road lacks.
      const whitesA = layA.whiteLaneLines.slice().sort((a, b) => a - b);
      const whitesB = layB.whiteLaneLines.slice().sort((a, b) => a - b);
      if (whitesA.length && whitesB.length) {
        const mappedB = whitesA.map(offA => mapOffsetAcross(infoA, offA, infoB, crossed));
        // Pair each A line to nearest B line (greedy), draw only solid pairs
        const usedB = new Set();
        for (let i = 0; i < mappedB.length; i++) {
          let bestJ = -1, bestD = Infinity;
          for (let j = 0; j < whitesB.length; j++) {
            if (usedB.has(j)) continue;
            const d = Math.abs(mappedB[i] - whitesB[j]);
            if (d < bestD) { bestD = d; bestJ = j; }
          }
          // Require a reasonably close match (within ~one lane) so a 3→2 drop
          // doesn't stretch a vanished lane line across the taper.
          if (bestJ < 0 || bestD > laneOffset() * 0.75) continue;
          usedB.add(bestJ);
          const pts = sampleMarkingCurve(
            infoA.at(whitesA[i]), awayA,
            infoB.at(whitesB[bestJ]), awayB,
            nSamp, softMul
          );
          strokeAlongAlpha(c, pts, pal.white, SKIN.lineW, broken, markAlpha);
        }
      }
    });
  }

  // ------------------------------------------------------------------
  // Section D — 3+ way intersection pavement (fillet polygon)
  //
  // Port of intersection.html's offset-edge + tangent-circle fillets.
  // Caps are forced to each approach's already-painted stub bed corners
  // so asphalt and borders meet mid-block roads exactly. No interior
  // lane / center markings yet.
  // ------------------------------------------------------------------

  const IX_SKIP_DEG = 165;

  function ixSub(a, b) { return { x: a.x - b.x, y: a.y - b.y }; }
  function ixAdd(a, b) { return { x: a.x + b.x, y: a.y + b.y }; }
  function ixScl(a, s) { return { x: a.x * s, y: a.y * s }; }
  function ixLen(a) { return Math.hypot(a.x, a.y); }
  function ixNorm(a) {
    const l = ixLen(a) || 1e-9;
    return { x: a.x / l, y: a.y / l };
  }
  function ixPerp(d) { return { x: -d.y, y: d.x }; }
  function ixDot(a, b) { return a.x * b.x + a.y * b.y; }
  function ixAngle(d) { return Math.atan2(d.y, d.x); }

  function ixLineIntersect(p1, d1, p2, d2) {
    const denom = d1.x * d2.y - d1.y * d2.x;
    if (Math.abs(denom) < 1e-9) return null;
    const diff = ixSub(p2, p1);
    const t = (diff.x * d2.y - diff.y * d2.x) / denom;
    return ixAdd(p1, ixScl(d1, t));
  }

  // list: [{dir, width, maxReach}] — dir unit away from node
  // returns {edges, capsByIndex, order, fillets, pts}
  function computeIntersection(node, list, R) {
    const n = list.length;
    const order = list.map((_, i) => i).sort(
      (a, b) => ixAngle(list[a].dir) - ixAngle(list[b].dir)
    );
    const pts = list.map(() => ({ left: null, right: null }));
    const fillets = [];
    const gaps = [];
    for (let k = 0; k < n; k++) {
      const i = order[k], j = order[(k + 1) % n];
      let gap = ixAngle(list[j].dir) - ixAngle(list[i].dir);
      while (gap <= 0) gap += 2 * Math.PI;
      while (gap > 2 * Math.PI) gap -= 2 * Math.PI;
      gaps.push([i, j, gap]);
    }
    for (const [i, j, gap] of gaps) {
      const dI = list[i].dir, wI = list[i].width;
      const dJ = list[j].dir, wJ = list[j].width;
      const nI = ixPerp(dI), nJ = ixPerp(dJ);
      const edgeIpt = ixAdd(node, ixScl(nI, wI / 2));
      const edgeJpt = ixAdd(node, ixScl(nJ, -wJ / 2));

      if (gap >= IX_SKIP_DEG * Math.PI / 180) { fillets.push(null); continue; }

      const C = ixLineIntersect(edgeIpt, dI, edgeJpt, dJ);
      if (!C) { fillets.push(null); continue; }

      let t = R / Math.tan(gap / 2);
      const maxT = Math.min(list[i].maxReach ?? 1e9, list[j].maxReach ?? 1e9);
      let Reff = R;
      if (t > maxT) { t = maxT; Reff = t * Math.tan(gap / 2); }
      if (t < 0) { fillets.push(null); continue; }

      const tangentI = ixAdd(C, ixScl(dI, t));
      const tangentJ = ixAdd(C, ixScl(dJ, t));
      const bis = ixNorm(ixAdd(dI, dJ));
      const centerDist = Reff / Math.sin(gap / 2);
      const center = ixAdd(C, ixScl(bis, centerDist));

      const fid = fillets.length;
      pts[i].left = tangentI; pts[i].leftFillet = fid;
      pts[j].right = tangentJ; pts[j].rightFillet = fid;
      fillets.push({ center, R: Reff, roadA: i, roadB: j });
    }

    function distAlong(p, idx) { return ixDot(ixSub(p, node), list[idx].dir); }

    for (let idx = 0; idx < n; idx++) {
      const d = list[idx].dir, w = list[idx].width, nrm = ixPerp(d);
      let L = pts[idx].left, Rp = pts[idx].right;
      if (L && !Rp) {
        const dd = distAlong(L, idx);
        Rp = ixAdd(ixAdd(node, ixScl(d, dd)), ixScl(nrm, -w / 2));
        pts[idx].right = Rp;
      } else if (Rp && !L) {
        const dd = distAlong(Rp, idx);
        L = ixAdd(ixAdd(node, ixScl(d, dd)), ixScl(nrm, w / 2));
        pts[idx].left = L;
      } else if (!L && !Rp) {
        const dd = Math.min(w, list[idx].maxReach || w);
        L = ixAdd(ixAdd(node, ixScl(d, dd)), ixScl(nrm, w / 2));
        Rp = ixAdd(ixAdd(node, ixScl(d, dd)), ixScl(nrm, -w / 2));
        pts[idx].left = L; pts[idx].right = Rp;
      }
    }

    const seq = [];
    const capsFinal = [];
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const d = list[i].dir, w = list[i].width, nrm = ixPerp(d);
      const rightArc = pts[i].right, leftArc = pts[i].left;
      const rightDist = ixDot(ixSub(rightArc, node), d);
      const leftDist = ixDot(ixSub(leftArc, node), d);
      const cd = Math.max(rightDist, leftDist);
      let finalRight = rightArc, finalLeft = leftArc;
      seq.push([i, 'right', rightArc]);
      if (rightDist < cd - 1e-6) {
        finalRight = ixAdd(ixAdd(node, ixScl(d, cd)), ixScl(nrm, -w / 2));
        seq.push([i, 'rightcap', finalRight]);
      }
      if (leftDist < cd - 1e-6) {
        finalLeft = ixAdd(ixAdd(node, ixScl(d, cd)), ixScl(nrm, w / 2));
        seq.push([i, 'leftcap', finalLeft]);
      }
      seq.push([i, 'left', leftArc]);
      capsFinal[i] = { p1: finalLeft, p2: finalRight };
    }

    const edges = [];
    const m = seq.length;
    for (let k = 0; k < m; k++) {
      const a = seq[k], b = seq[(k + 1) % m];
      let fid = null;
      if (a[0] !== b[0]) {
        for (let f = 0; f < fillets.length; f++) {
          const fl = fillets[f];
          if (fl && fl.roadA === a[0] && fl.roadB === b[0]
              && a[1] === 'left' && b[1] === 'right') { fid = f; break; }
        }
      }
      if (fid !== null) {
        const fl = fillets[fid];
        edges.push({ type: 'arc', p0: a[2], p1: b[2], center: fl.center, r: fl.R, role: 'outer' });
      } else {
        edges.push({ type: 'line', p0: a[2], p1: b[2], role: 'outer' });
      }
    }
    return { edges, capsByIndex: capsFinal, order, fillets, pts };
  }

  // Build arms anchored to stub bed corners (same lateral frame as Section A).
  function buildIntersectionArms(nd, nodeX, nodeY) {
    const dirs = computeNodeDirections(nd, nodeX, nodeY);
    if (dirs.length < 3) return null;
    const node = { x: nodeX, y: nodeY };
    const arms = [];
    for (let i = 0; i < dirs.length; i++) {
      const info = directionEdgeInfo(dirs[i]);
      if (!info) return null;
      const away = { x: dirs[i].awayX, y: dirs[i].awayY };
      const nrm = ixPerp(away);
      // left = +perp(away), right = -perp(away). bedA/bedB are in segment
      // start→end frame; when !isStart that frame is flipped vs away.
      const stub = stubPointFor(dirs[i]);
      const stubDist = Math.hypot(stub.x - nodeX, stub.y - nodeY);
      if (stubDist < 0.5) return null;
      const toA = ixDot(ixSub(info.bedA, stub), nrm);
      const toB = ixDot(ixSub(info.bedB, stub), nrm);
      // Pick which bed corner is on +nrm (left) vs -nrm (right).
      let stubLeft, stubRight;
      if (toB >= toA) {
        stubLeft = info.bedB;
        stubRight = info.bedA;
      } else {
        stubLeft = info.bedA;
        stubRight = info.bedB;
      }
      arms.push({
        dir: away,
        width: info.lay.bedHalf * 2,
        maxReach: Math.max(1, stubDist * 0.98),
        stubDist,
        stubLeft,
        stubRight,
        info
      });
    }
    return { node, arms };
  }

  // Rebuild ring so each approach cap is exactly the painted stub bed edge.
  function stubAnchoredEdges(arms, raw) {
    const n = arms.length;
    const order = raw.order;
    const pts = raw.pts;
    const fillets = raw.fillets;
    const edges = [];

    for (let k = 0; k < n; k++) {
      const i = order[k];
      const j = order[(k + 1) % n];
      const stubR = arms[i].stubRight;
      const stubL = arms[i].stubLeft;
      const nextR = arms[j].stubRight;

      // Cap across the stub tip (fill only — do not stroke).
      edges.push({ type: 'line', p0: stubR, p1: stubL, role: 'cap' });

      // Connect this arm's left to next arm's right via fillet (or line).
      // Arc endpoints must be the true tangent points (on the circle);
      // short lines bridge stub corners ↔ tangents so canvas arc stays clean.
      const leftArc = pts[i].left;
      const rightArc = pts[j].right;
      let fl = null;
      for (let f = 0; f < fillets.length; f++) {
        if (fillets[f] && fillets[f].roadA === i && fillets[f].roadB === j) {
          fl = fillets[f];
          break;
        }
      }

      if (fl && leftArc && rightArc) {
        // Always bridge stub ↔ tangents so the ring stays continuous even
        // when the segments are tiny (path tracer only lineTo's each p1).
        edges.push({ type: 'line', p0: stubL, p1: leftArc, role: 'outer' });
        edges.push({
          type: 'arc', p0: leftArc, p1: rightArc,
          center: fl.center, r: fl.R, role: 'outer'
        });
        edges.push({ type: 'line', p0: rightArc, p1: nextR, role: 'outer' });
      } else {
        edges.push({ type: 'line', p0: stubL, p1: nextR, role: 'outer' });
      }
    }
    return edges;
  }

  function traceIntersectionPath(c, edges) {
    if (!edges || !edges.length) return;
    c.beginPath();
    let first = true;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (first) { c.moveTo(e.p0.x, e.p0.y); first = false; }
      if (e.type === 'line') {
        c.lineTo(e.p1.x, e.p1.y);
      } else {
        const a0 = Math.atan2(e.p0.y - e.center.y, e.p0.x - e.center.x);
        let a1 = Math.atan2(e.p1.y - e.center.y, e.p1.x - e.center.x);
        let da = a1 - a0;
        while (da <= -Math.PI) da += 2 * Math.PI;
        while (da > Math.PI) da -= 2 * Math.PI;
        c.arc(e.center.x, e.center.y, e.r, a0, a0 + da, da < 0);
      }
    }
    c.closePath();
  }

  function strokeOuterEdges(c, edges, edgeColor) {
    c.strokeStyle = edgeColor;
    c.lineWidth = 0.8;
    c.lineCap = 'butt';
    c.lineJoin = 'round';
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (e.role === 'cap') continue;
      c.beginPath();
      c.moveTo(e.p0.x, e.p0.y);
      if (e.type === 'line') {
        c.lineTo(e.p1.x, e.p1.y);
      } else {
        const a0 = Math.atan2(e.p0.y - e.center.y, e.p0.x - e.center.x);
        let a1 = Math.atan2(e.p1.y - e.center.y, e.p1.x - e.center.x);
        let da = a1 - a0;
        while (da <= -Math.PI) da += 2 * Math.PI;
        while (da > Math.PI) da -= 2 * Math.PI;
        c.arc(e.center.x, e.center.y, e.r, a0, a0 + da, da < 0);
      }
      c.stroke();
    }
  }

  function drawIntersectionPavementCanvas(c) {
    if (!roadSkinRealistic) return;
    if (typeof nodes === 'undefined' || !nodes) return;
    const lod = typeof getRoadLodLevel === 'function'
      ? getRoadLodLevel(typeof view !== 'undefined' ? view.scale : 1)
      : 2;
    if (lod < 1) return;
    const vp = (typeof _drawVp !== 'undefined' && _drawVp)
      || (typeof getWorldViewport === 'function' ? getWorldViewport(40) : null);

    const pal = palette(false);
    const roadAlpha = (typeof ROAD_LANE_OPACITY === 'number') ? ROAD_LANE_OPACITY : 1;
    const stubR = (typeof STUB_R === 'number') ? STUB_R : 13;
    const filletR = stubR * 0.55;

    nodes.forEach((nd, nodeKey) => {
      if (!nd.segments || nd.segments.length < 3) return;
      // Merge joins get their own flush pavement (drawMergeJunctionsCanvas)
      if (typeof getMergeJunction === 'function' && getMergeJunction(nodeKey)) return;

      const parts = String(nodeKey).split(',');
      const nodeX = Number(parts[0]), nodeY = Number(parts[1]);
      if (typeof pointInView === 'function' && !pointInView(nodeX, nodeY, vp, 40)) return;

      const built = buildIntersectionArms(nd, nodeX, nodeY);
      if (!built || built.arms.length < 3) return;

      const raw = computeIntersection(built.node, built.arms, filletR);
      const edges = stubAnchoredEdges(built.arms, raw);
      if (!edges.length) return;

      c.save();
      c.globalAlpha = Math.min(1, roadAlpha);
      c.fillStyle = pal.asphalt;
      traceIntersectionPath(c, edges);
      c.fill();
      strokeOuterEdges(c, edges, pal.edge);
      c.restore();
    });
  }

  // ------------------------------------------------------------------
  // Section E — merge ramp join: continuous pavement + demo gore()
  //
  // Demo treats the join as an edge ribbon (ramp → gore → accel), not a
  // 3-leg stub junction. Paint one asphalt region from ramp samples into
  // the widened accel bed, then chevron the gore between ramp inner edge
  // and main-road outer edge (mg.edge).
  // ------------------------------------------------------------------
  function sampleMergeRampCurve(meta, n) {
    const q = meta && meta.curve;
    if (!q) return [];
    const N = n || 40;
    const cubic = q.c1x != null && q.c2x != null;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, mt = 1 - t;
      let x, y;
      if (cubic) {
        const mt2 = mt * mt, t2 = t * t;
        x = mt2 * mt * q.x1 + 3 * mt2 * t * q.c1x + 3 * mt * t2 * q.c2x + t2 * t * q.x2;
        y = mt2 * mt * q.y1 + 3 * mt2 * t * q.c1y + 3 * mt * t2 * q.c2y + t2 * t * q.y2;
      } else {
        x = mt * mt * q.x1 + 2 * mt * t * q.cx + t * t * q.x2;
        y = mt * mt * q.y1 + 2 * mt * t * q.cy + t * t * q.y2;
      }
      pts.push({ x, y, t });
    }
    // Tangents / side normals (left of travel)
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      pts[i].tx = dx / len;
      pts[i].ty = dy / len;
      pts[i].nx = -pts[i].ty;
      pts[i].ny = pts[i].tx;
    }
    return pts;
  }

  function mergeMg(meta) {
    if (!meta) return null;
    if (meta.mg && meta.mg.P && meta.mg.u && meta.mg.D != null) return meta.mg;
    // Back-compat for maps saved before mg was persisted
    if (!meta.curve || !meta.D) return null;
    const D = meta.D;
    const perpD = { x: -D.y, y: D.x };
    const u = meta.side === 'right' ? perpD : { x: -perpD.x, y: -perpD.y };
    const P = { x: meta.curve.x2, y: meta.curve.y2 };
    const edge = laneOffset() * 1.5;
    const G = {
      x: P.x + u.x * (edge + laneOffset() * 0.5),
      y: P.y + u.y * (edge + laneOffset() * 0.5)
    };
    return { P, G, u, D, edge };
  }

  // Blend path normal toward main-road u near the tip so ribbon meets O/G flush.
  function mergeTipNormal(p, u, blendStart) {
    const t = p.t != null ? p.t : 0;
    const w = t <= blendStart ? 0 : (t - blendStart) / Math.max(1e-6, 1 - blendStart);
    const nx = p.nx * (1 - w) + u.x * w;
    const ny = p.ny * (1 - w) + u.y * w;
    const n = Math.hypot(nx, ny) || 1;
    return { x: nx / n, y: ny / n };
  }

  // Outer = merge shoulder (same half-space as u), inner = toward thru bed.
  // Sign is per-sample: a mid-path flip breaks once tip normals blend onto u.
  function mergeRibbonSides(p, u, half, blendStart) {
    const nrm = mergeTipNormal(p, u, blendStart);
    const sign = (nrm.x * u.x + nrm.y * u.y) >= 0 ? 1 : -1;
    return {
      outer: { x: p.x + nrm.x * sign * half, y: p.y + nrm.y * sign * half },
      inner: { x: p.x - nrm.x * sign * half, y: p.y - nrm.y * sign * half },
      nrm, sign
    };
  }

  // Project a point onto the outer half-space of O (never into the thru bed).
  function clampOutsideEdge(pt, O, u) {
    const g = (pt.x - O.x) * u.x + (pt.y - O.y) * u.y;
    if (g >= 0) return pt;
    return { x: pt.x - u.x * g, y: pt.y - u.y * g };
  }

  // Chaikin corner-cutting on a closed ring → smooth triangle edges.
  function chaikinClosed(pts, iters) {
    if (!pts || pts.length < 3) return pts || [];
    let cur = pts.slice();
    const nIter = iters != null ? iters : 2;
    for (let k = 0; k < nIter; k++) {
      const next = [];
      const n = cur.length;
      for (let i = 0; i < n; i++) {
        const a = cur[i], b = cur[(i + 1) % n];
        next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
        next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
      }
      cur = next;
    }
    return cur;
  }

  // Open Chaikin that keeps endpoints (smooths the long gore sides / tip approach).
  function chaikinOpen(pts, iters) {
    if (!pts || pts.length < 3) return pts || [];
    let cur = pts.slice();
    const nIter = iters != null ? iters : 2;
    for (let k = 0; k < nIter; k++) {
      const next = [cur[0]];
      for (let i = 0; i < cur.length - 1; i++) {
        const a = cur[i], b = cur[i + 1];
        next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
        next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
      }
      next.push(cur[cur.length - 1]);
      cur = next;
    }
    return cur;
  }

  // Demo gore() — walk ramp samples, project to main edge at O = P+u*edge.
  // Outline is Chaikin-smoothed so the gore triangle has soft edges / tip.
  function drawMergeGore(c, mj) {
    const meta = mj.ramp.merge;
    const mg = mergeMg(meta);
    if (!mg) return;
    // Demo W is full lane width; chevrons scale with that.
    const W = laneOffset();
    const half = W * 0.5;
    const O = { x: mg.P.x + mg.u.x * mg.edge, y: mg.P.y + mg.u.y * mg.edge };
    const u = mg.u, D = mg.D;
    const rampPts = sampleMergeRampCurve(meta, 72);
    if (rampPts.length < 2) return;

    const ins = [], ed = [];
    for (let i = rampPts.length - 1; i >= 0; i--) {
      const p = rampPts[i];
      // Earlier blend → normals ease into u before the tip (less jagged nose)
      const sides = mergeRibbonSides(p, u, half, 0.62);
      const ix = sides.inner.x, iy = sides.inner.y;
      const g = (ix - O.x) * u.x + (iy - O.y) * u.y;
      // Walk tip→base: skip knife-thin tip samples, stop past the gore
      if (g < W * 0.08) continue;
      if (g > W * 1.5) break;
      ins.push({ x: ix, y: iy });
      ed.push({ x: ix - u.x * g, y: iy - u.y * g });
    }
    if (ins.length < 2) return;

    // Soft nose cap at the tip end of the walk (ins[0] is nearest the join)
    const tipIns = ins[0];
    const tipEd = ed[0];
    const tipMid = {
      x: (tipIns.x + tipEd.x) * 0.5 - D.x * (W * 0.1),
      y: (tipIns.y + tipEd.y) * 0.5 - D.y * (W * 0.1)
    };
    // Ring: tip cap → along inner (toward base) → back along main edge
    const ringRaw = [tipMid].concat(ins, ed.slice().reverse());
    const ring = chaikinClosed(ringRaw, 2);
    const insSmooth = chaikinOpen(ins, 2);

    c.save();
    c.beginPath();
    c.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) c.lineTo(ring[i].x, ring[i].y);
    c.closePath();
    c.fillStyle = '#505357';
    c.fill();
    c.clip();

    // Demo: for (a=-4; a>-W*16; a-=11) V with [0,-9],[W*.75,0],[W*1.5,-9]
    c.strokeStyle = '#f2f2f2';
    c.lineWidth = 0.5;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (let a = -4; a > -W * 16; a -= 3.5) {
      c.beginPath();
      const verts = [[0, -2.6], [W * 0.75, 0], [W * 1.5, -2.6]];
      for (let vi = 0; vi < verts.length; vi++) {
        const v = verts[vi][0], dv = verts[vi][1];
        const x = O.x + D.x * (a + dv) + u.x * v;
        const y = O.y + D.y * (a + dv) + u.y * v;
        if (vi === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.stroke();
    }
    c.restore();

    c.save();
    c.strokeStyle = '#f2f2f2';
    c.lineWidth = 0.45;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(insSmooth[0].x, insSmooth[0].y);
    for (let i = 1; i < insSmooth.length; i++) c.lineTo(insSmooth[i].x, insSmooth[i].y);
    c.stroke();
    c.restore();
  }

  // Zipper merges: gore/ribbon are painted from ramp.mg at G — not from a
  // 3-leg T into the through centerline. Legacy nose joins still work via mj.
  function eachMergeEntrance(cb) {
    if (typeof segments === 'undefined' || !segments) return;
    const seen = new Set();
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg.merge || seg.merge.role !== 'ramp' || seg.merge.nose) continue;
      const gid = seg.merge.gid || ('r' + seg.id);
      if (seen.has(gid)) continue;
      seen.add(gid);
      const mg = mergeMg(seg.merge);
      if (!mg) continue;
      cb(seg, seg.merge, mg);
    }
  }

  function drawMergeJunctionsCanvas(c) {
    if (!roadSkinRealistic) return;
    if (typeof segments === 'undefined' || !segments) return;
    const lod = typeof getRoadLodLevel === 'function'
      ? getRoadLodLevel(typeof view !== 'undefined' ? view.scale : 1)
      : 2;
    if (lod < 1) return;
    const vp = (typeof _drawVp !== 'undefined' && _drawVp)
      || (typeof getWorldViewport === 'function' ? getWorldViewport(60) : null);
    const pal = palette(false);
    const roadAlpha = (typeof ROAD_LANE_OPACITY === 'number') ? ROAD_LANE_OPACITY : 1;
    const half = laneOffset() * 0.5;

    eachMergeEntrance((rampSeg, meta, mg) => {
      const G = mg.G || {
        x: mg.P.x + mg.u.x * (mg.edge + half),
        y: mg.P.y + mg.u.y * (mg.edge + half)
      };
      if (typeof pointInView === 'function' && !pointInView(G.x, G.y, vp, 80)) return;

      const rampPts = sampleMergeRampCurve(meta, 48);
      if (rampPts.length < 2) return;

      const O = { x: mg.P.x + mg.u.x * mg.edge, y: mg.P.y + mg.u.y * mg.edge };
      const u = mg.u;
      const side = meta.side || 'right';

      // One-way ribbon stops where its inner edge meets the main road.
      // The accel lane is already painted past that — don't keep drawing the ramp.
      let cut = rampPts.length;
      for (let i = 0; i < rampPts.length; i++) {
        const probe = mergeRibbonSides(rampPts[i], u, half, 0.78);
        const g = (probe.inner.x - O.x) * u.x + (probe.inner.y - O.y) * u.y;
        if (g <= half * 0.2) { cut = Math.max(2, i); break; }
      }
      const drawn = rampPts.slice(0, cut);

      const outer = [], inner = [];
      for (let i = 0; i < drawn.length; i++) {
        const sides = mergeRibbonSides(drawn[i], u, half, 0.78);
        outer.push(clampOutsideEdge(sides.outer, O, u));
        inner.push(clampOutsideEdge(sides.inner, O, u));
      }

      c.save();
      c.globalAlpha = Math.min(1, roadAlpha);
      c.fillStyle = pal.asphalt;

      c.beginPath();
      c.moveTo(outer[0].x, outer[0].y);
      for (let i = 1; i < outer.length; i++) c.lineTo(outer[i].x, outer[i].y);
      for (let i = inner.length - 1; i >= 0; i--) c.lineTo(inner[i].x, inner[i].y);
      c.closePath();
      c.fill();

      // Legacy nose join: fill up↔widened-accel gap at the 3-leg gore node
      if (typeof nodes !== 'undefined' && nodes && typeof getMergeJunction === 'function') {
        const joinKey = (typeof getNodeKey === 'function')
          ? getNodeKey(mg.P.x, mg.P.y)
          : (mg.P.x + ',' + mg.P.y);
        const mj = getMergeJunction(joinKey);
        if (mj && mj.kind !== 'taper' && mj.up && mj.accel) {
          const nd = nodes.get(joinKey);
          if (nd) {
            const parts = String(joinKey).split(',');
            const nodeX = Number(parts[0]), nodeY = Number(parts[1]);
            const dirs = computeNodeDirections(nd, nodeX, nodeY);
            const upInfo = dirs.map(d => directionEdgeInfo(d)).find(i => i && i.dir.segment === mj.up);
            const acInfo = dirs.map(d => directionEdgeInfo(d)).find(i => i && i.dir.segment === mj.accel);
            if (upInfo && acInfo) {
              const sideProj = (p) => (p.x - nodeX) * u.x + (p.y - nodeY) * u.y;
              const pairBeds = (info) => {
                const a = info.bedA, b = info.bedB;
                return sideProj(a) <= sideProj(b) ? { near: a, far: b } : { near: b, far: a };
              };
              const upB = pairBeds(upInfo);
              const acB = pairBeds(acInfo);
              c.beginPath();
              c.moveTo(upB.near.x, upB.near.y);
              c.lineTo(upB.far.x, upB.far.y);
              c.lineTo(acB.far.x, acB.far.y);
              c.lineTo(acB.near.x, acB.near.y);
              c.closePath();
              c.fill();
            }
          }
        }
      }

      if (lod >= 1) {
        c.globalAlpha = Math.min(1, roadAlpha * 0.92);
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.lineWidth = SKIN.edgeW;
        const leftSide = side === 'right' ? inner : outer;
        const rightSide = side === 'right' ? outer : inner;
        c.strokeStyle = pal.yellow;
        c.beginPath();
        c.moveTo(leftSide[0].x, leftSide[0].y);
        for (let i = 1; i < leftSide.length; i++) c.lineTo(leftSide[i].x, leftSide[i].y);
        c.stroke();
        c.strokeStyle = pal.white;
        c.beginPath();
        c.moveTo(rightSide[0].x, rightSide[0].y);
        for (let i = 1; i < rightSide.length; i++) c.lineTo(rightSide[i].x, rightSide[i].y);
        c.stroke();
      }
      c.restore();

      drawMergeGore(c, { ramp: rampSeg });
    });
  }

  // ------------------------------------------------------------------
  // Monkey-patch render hooks (same pattern as items.js)
  // ------------------------------------------------------------------
  function installPatches() {
    if (typeof drawSegmentGeometryCanvas === 'function' && !drawSegmentGeometryCanvas._laneSkinPatched) {
      const orig = drawSegmentGeometryCanvas;
      function wrappedDrawSegmentGeometry(c, x1, y1, x2, y2, lanesIn, lanesOut, laneAlpha, arrowAlpha, dash, segId) {
        if (!roadSkinRealistic) {
          return orig(c, x1, y1, x2, y2, lanesIn, lanesOut, laneAlpha, arrowAlpha, dash, segId);
        }
        return paintSegmentSkin(c, x1, y1, x2, y2, lanesIn, lanesOut, laneAlpha, arrowAlpha, dash, segId);
      }
      wrappedDrawSegmentGeometry._laneSkinPatched = true;
      drawSegmentGeometryCanvas = wrappedDrawSegmentGeometry;
    }

    if (typeof drawAllSegmentsCanvas === 'function' && !drawAllSegmentsCanvas._laneSkinPatched) {
      const orig = drawAllSegmentsCanvas;
      function wrappedDrawAllSegments(c) {
        orig(c);
        if (roadSkinRealistic) drawApproachLimitLinesCanvas(c);
      }
      wrappedDrawAllSegments._laneSkinPatched = true;
      drawAllSegmentsCanvas = wrappedDrawAllSegments;
    }

    if (typeof drawAllJunctionsCanvas === 'function' && !drawAllJunctionsCanvas._laneSkinPatched) {
      const orig = drawAllJunctionsCanvas;
      function wrappedDrawAllJunctions(c) {
        // Pavement first so turn signs / path-edit overlays stay on top.
        if (roadSkinRealistic) {
          drawIntersectionPavementCanvas(c);
          drawMergeJunctionsCanvas(c);
          drawLaneTransitionsCanvas(c);
        }
        orig(c);
      }
      wrappedDrawAllJunctions._laneSkinPatched = true;
      drawAllJunctionsCanvas = wrappedDrawAllJunctions;
    }

    // Hide colored debug lane curves on plain 2-leg connectors in Realistic
    // mode (unless Path edit is on) — they were tinting the asphalt black/dark.
    if (typeof laneGraphColorForEdge === 'function' && !laneGraphColorForEdge._laneSkinPatched) {
      const origColor = laneGraphColorForEdge;
      function wrappedLaneGraphColor(nodeKey, edge) {
        if (roadSkinRealistic
            && (typeof laneGraphEditMode === 'undefined' || !laneGraphEditMode)) {
          const nd = (typeof nodes !== 'undefined' && nodes) ? nodes.get(nodeKey) : null;
          if (isPlainTwoWayConnector(nd)) return 'rgba(0,0,0,0)';
        }
        return origColor(nodeKey, edge);
      }
      wrappedLaneGraphColor._laneSkinPatched = true;
      laneGraphColorForEdge = wrappedLaneGraphColor;
    }
  }

  // Expose for debugging
  window.drawApproachLimitLinesCanvas = drawApproachLimitLinesCanvas;
  window.drawLaneTransitionsCanvas = drawLaneTransitionsCanvas;
  window.drawIntersectionPavementCanvas = drawIntersectionPavementCanvas;
  window.drawMergeJunctionsCanvas = drawMergeJunctionsCanvas;
  window.paintSegmentSkin = paintSegmentSkin;
  window.setRoadSkinRealistic = setRoadSkinRealistic;

  function boot() {
    injectSkinToggle();
    installPatches();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
