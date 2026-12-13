// Owns: map serialize/save/load, blank/export/import, approach/signal restore
// Expects: segments, nodes, view helpers, refOverlay*, merge helpers, signals APIs
// Exposes: serializeCurrentMap, loadMapData, saveCurrentMap, loadSelectedMap,
//          deleteSelectedMap, newBlankMap, exportMapFile, importMapFile,
//          readMapsStore, refreshMapListUI, currentMapName, clearRoadNetwork
// Load before: units.js, items.js (they monkey-patch serializeCurrentMap / loadMapData)

// ============================================================
// MAP SAVE / LOAD
// ============================================================
const MAPS_STORAGE_KEY = 'trafficSim3_8_saved_maps';
let currentMapName = null;

function setMapsStatus(msg) {
  const el = document.getElementById('maps-status');
  if (el) el.textContent = msg || '';
}

function readMapsStore() {
  try {
    const raw = localStorage.getItem(MAPS_STORAGE_KEY);
    if (!raw) return { maps: {}, lastLoaded: null };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { maps: {}, lastLoaded: null };
    if (!parsed.maps || typeof parsed.maps !== 'object') parsed.maps = {};
    return parsed;
  } catch (e) {
    return { maps: {}, lastLoaded: null };
  }
}

function writeMapsStore(store) {
  localStorage.setItem(MAPS_STORAGE_KEY, JSON.stringify(store));
}

function refreshMapListUI(selectName) {
  const store = readMapsStore();
  const sel = document.getElementById('map-list');
  if (!sel) return;
  const names = Object.keys(store.maps).sort((a, b) => a.localeCompare(b));
  sel.innerHTML = names.length
    ? names.map(n => '<option value="' + n.replace(/"/g, '&quot;') + '">' + n + '</option>').join('')
    : '<option value="">(no saved maps)</option>';
  const pick = selectName || store.lastLoaded || names[0] || '';
  if (pick && names.includes(pick)) sel.value = pick;
  const nameInput = document.getElementById('map-name');
  if (nameInput && !nameInput.value && pick) nameInput.value = pick;
}

function applyMapSettingsUI() {
  const uturnBtn = document.getElementById('btn-uturn');
  if (uturnBtn) {
    if (!uturnBtn.querySelector('img, svg, .sign, .ico')) {
      uturnBtn.textContent = includeUturns ? 'On' : 'Off';
    }
    uturnBtn.classList.toggle('active', includeUturns);
    uturnBtn.classList.toggle('on', includeUturns);
    uturnBtn.setAttribute('aria-pressed', includeUturns ? 'true' : 'false');
  }
  const commonBtn = document.getElementById('btn-common');
  if (commonBtn) {
    if (!commonBtn.querySelector('img, svg, .sign, .ico')) {
      commonBtn.textContent = commonSense ? 'On' : 'Off';
    }
    commonBtn.classList.toggle('active', commonSense);
    commonBtn.classList.toggle('on', commonSense);
    commonBtn.setAttribute('aria-pressed', commonSense ? 'true' : 'false');
  }
}

function serializeMapSignals() {
  const out = {};
  nodes.forEach((nd, key) => {
    if (!nd.signal || nd.count < 3) return;
    const sig = nd.signal;
    out[key] = {
      enabled: sig.enabled,
      rightOnRed: sig.rightOnRed,
      protectedLeft: sig.protectedLeft,
      leftModePolicy: sig.leftModePolicy || 'auto',
      leftModeBySeg: Object.assign({}, sig.leftModeBySeg || {}),
      groupGreen: (sig.groupGreen || []).slice(),
      timingManual: !!sig.timingManual,
      signalManual: !!sig.signalManual,
      timing: Object.assign({}, sig.timing || {}),
      overrides: [...(sig.overrides instanceof Map ? sig.overrides.entries() : Object.entries(sig.overrides || {}))],
      phaseIndex: sig.phaseIndex || 0,
      phaseT: sig.phaseT || 0
    };
  });
  return out;
}

function serializeLaneTurns() {
  const out = {};
  nodes.forEach((nd, key) => {
    if (!nd.laneTurns) return;
    const entries = Object.keys(nd.laneTurns);
    if (!entries.length) return;
    out[key] = Object.assign({}, nd.laneTurns);
  });
  return out;
}

function serializeApproachControls() {
  const out = {};
  nodes.forEach((nd, key) => {
    if (!nd.approachControls) return;
    const bag = {};
    Object.keys(nd.approachControls).forEach(sid => {
      const t = nd.approachControls[sid];
      if (t === 'stop' || t === 'yield' || t === 'row') bag[sid] = t;
    });
    if (!Object.keys(bag).length) return;
    out[key] = bag;
    if (nd.controlPresetIdx != null) out[key]._preset = nd.controlPresetIdx;
    if (nd.controlsManual) out[key]._manual = 1;
  });
  return out;
}

function applySavedApproachControls(saved) {
  if (!saved || typeof saved !== 'object') return;
  Object.keys(saved).forEach(key => {
    const nd = nodes.get(key);
    if (!nd) return;
    const bag = saved[key] || {};
    nd.approachControls = {};
    Object.keys(bag).forEach(sid => {
      if (sid === '_preset') {
        nd.controlPresetIdx = bag._preset | 0;
        return;
      }
      if (sid === '_manual') {
        nd.controlsManual = !!bag._manual;
        return;
      }
      const t = bag[sid];
      if (t === 'stop' || t === 'yield' || t === 'row') {
        nd.approachControls[String(sid)] = t;
      }
    });
    if (bag._manual == null) {
      nd.controlsManual = junctionHasApproachControls(nd);
    }
    disableSignalsForControls(nd);
  });
}

function applySavedLaneTurns(saved) {
  if (!saved || typeof saved !== 'object') return;
  Object.keys(saved).forEach(key => {
    const nd = nodes.get(key);
    if (!nd) return;
    const bag = Object.assign({}, saved[key] || {});
    nd.laneTurns = bag;
    // Migrate legacy "segId:laneIdx" → segment.laneTurnsStart/End
    Object.keys(bag).forEach(lk => {
      const parts = lk.split(':');
      const segId = Number(parts[0]);
      const laneIdx = parts[1];
      const mode = bag[lk];
      if (!isFinite(segId) || laneIdx == null || !mode) return;
      const seg = findSegmentById(segId);
      if (!seg) return;
      const [nx, ny] = key.split(',').map(Number);
      const atStart = seg.startNode.x === nx && seg.startNode.y === ny;
      const store = getSegmentApproachTurns(seg, atStart);
      store[String(laneIdx)] = mode;
    });
  });
}

function serializeRefOverlay() {
  if (!refOverlay.active) return null;
  return {
    layer: refOverlay.layer,
    west: refOverlay.west,
    south: refOverlay.south,
    east: refOverlay.east,
    north: refOverlay.north,
    x: refOverlay.x,
    y: refOverlay.y,
    w: refOverlay.w,
    h: refOverlay.h,
    baseW: refOverlay.baseW,
    baseH: refOverlay.baseH,
    scaleMul: refOverlay.scaleMul,
    aspect: refOverlay.aspect,
    rotation: refOverlay.rotation,
    opacity: refOverlay.opacity,
    visible: refOverlay.visible,
    locked: refOverlay.locked
  };
}

function applySavedRefOverlay(saved) {
  if (!saved || typeof saved !== 'object' || saved.west == null) {
    clearRefOverlay();
    return;
  }
  refOverlay.active = true;
  refOverlay.layer = saved.layer || 'satellite';
  refOverlay.west = saved.west;
  refOverlay.south = saved.south;
  refOverlay.east = saved.east;
  refOverlay.north = saved.north;
  refOverlay.x = saved.x;
  refOverlay.y = saved.y;
  refOverlay.w = saved.w;
  refOverlay.h = saved.h;
  refOverlay.baseW = saved.baseW || saved.w;
  refOverlay.baseH = saved.baseH || saved.h;
  refOverlay.scaleMul = saved.scaleMul != null ? saved.scaleMul : 1;
  refOverlay.aspect = saved.aspect || (refOverlay.w / Math.max(1, refOverlay.h));
  refOverlay.rotation = saved.rotation || 0;
  refOverlay.opacity = saved.opacity != null ? saved.opacity : 0.7;
  refOverlay.visible = saved.visible !== false;
  refOverlay.locked = saved.locked !== false;
  refOverlay.editing = false;
  refOverlayDrag = null;
  destroyRefLiveMap();
  renderRefOverlay();
  updateRefOverlayUI();
  setTraceStatus('Overlay restored · ' + (refOverlay.locked ? 'locked' : 'Adjust to tweak'));
}

function serializeCurrentMap(name) {
  const dirs = s => getRoadDirs(s);
  return {
    version: 1,
    name: name || currentMapName || 'Untitled',
    savedAt: new Date().toISOString(),
    includeUturns,
    commonSense,
    segmentCounter,
    segments: segments.map(s => {
      const d = dirs(s);
      const out = {
        id: s.id,
        startNode: { x: s.startNode.x, y: s.startNode.y },
        endNode: { x: s.endNode.x, y: s.endNode.y },
        lanesIn: s.lanesIn != null ? s.lanesIn : d.lanesIn,
        lanesOut: s.lanesOut != null ? s.lanesOut : d.lanesOut,
        laneCount: s.laneCount != null ? s.laneCount : (d.lanesIn + d.lanesOut)
      };
      if (s.stubInsetStart != null) out.stubInsetStart = s.stubInsetStart;
      if (s.stubInsetEnd != null) out.stubInsetEnd = s.stubInsetEnd;
      if (s.laneTurnsStart && Object.keys(s.laneTurnsStart).length) {
        out.laneTurnsStart = Object.assign({}, s.laneTurnsStart);
      }
      if (s.laneTurnsEnd && Object.keys(s.laneTurnsEnd).length) {
        out.laneTurnsEnd = Object.assign({}, s.laneTurnsEnd);
      }
      if (s.laneExitsStart && Object.keys(s.laneExitsStart).length) {
        out.laneExitsStart = JSON.parse(JSON.stringify(s.laneExitsStart));
      }
      if (s.laneExitsEnd && Object.keys(s.laneExitsEnd).length) {
        out.laneExitsEnd = JSON.parse(JSON.stringify(s.laneExitsEnd));
      }
      if (s.underpasses && s.underpasses.length) {
        out.underpasses = s.underpasses.map(u => ({
          t0: u.t0, t1: u.t1, otherId: u.otherId, x: u.x, y: u.y
        }));
      }
      if (s.merge) out.merge = JSON.parse(JSON.stringify(s.merge));
      return out;
    }),
    signals: serializeMapSignals(),
    laneTurns: serializeLaneTurns(), // legacy junction-keyed format
    approachControls: serializeApproachControls(),
    spawners: typeof exportMapSpawners === 'function' ? exportMapSpawners() : [],
    parking: typeof serializeParking === 'function' ? serializeParking() : [],
    parkingCounter: typeof parkingCounter !== 'undefined' ? parkingCounter : 1,
    zones: typeof serializeZones === 'function' ? serializeZones() : [],
    zoneCounter: typeof zoneCounter !== 'undefined' ? zoneCounter : 1,
    refOverlay: serializeRefOverlay()
  };
}

function rebuildNodesFromSegments() {
  nodes = new Map();
  segments.forEach(seg => {
    const startKey = getNodeKey(seg.startNode.x, seg.startNode.y);
    const endKey = getNodeKey(seg.endNode.x, seg.endNode.y);
    if (!nodes.has(startKey)) nodes.set(startKey, { count: 0, segments: [] });
    if (!nodes.has(endKey)) nodes.set(endKey, { count: 0, segments: [] });
    nodes.get(startKey).segments.push(seg);
    nodes.get(startKey).count++;
    nodes.get(endKey).segments.push(seg);
    nodes.get(endKey).count++;
    seg.lineElements = [];
  });
}

function clearRoadNetwork() {
  if (isBuilding()) cancelBuild();
  if (buildMode) setBuildMode(false);
  if (deleteMode) setDeleteMode(false);
  if (upgradeMode) setUpgradeMode(false);
  if (typeof driveMode !== 'undefined' && driveMode && typeof toggleDriveMode === 'function') toggleDriveMode();
  if (typeof resetSimulationForMapLoad === 'function') resetSimulationForMapLoad();
  if (typeof clearParking === 'function') clearParking(false);
  if (typeof clearZones === 'function') clearZones(false);
  segments = [];
  nodes = new Map();
  segmentCounter = 1;
  ghostPreview = null;
  cursorSnap = null;
  startMarker = null;
  approachHandleHover = null;
  hoveredLaneNode = null;
  clearSelectedEdge();
  cancelEdgeEndDrag();
  if (typeof clearSignalSelection === 'function') clearSignalSelection();
}

function applySavedSignals(savedSignals) {
  if (!savedSignals || typeof savedSignals !== 'object') return;
  Object.keys(savedSignals).forEach(key => {
    const nd = nodes.get(key);
    const sd = savedSignals[key];
    if (!nd || !sd) return;

    const timing = Object.assign(
      {},
      typeof DEFAULT_TIMING !== 'undefined' ? DEFAULT_TIMING : { green: 8, yellow: 3.2, allRed: 1.6, protLeft: 4.5 },
      sd.timing || {}
    );
    const overrides = new Map(Array.isArray(sd.overrides) ? sd.overrides : Object.entries(sd.overrides || {}));

    // Live junction already has heads (traffic-state restore) — patch in place.
    // Never replace the object: that wiped heads/DOM links and killed the lights.
    if (nd.signal && nd.signal.heads && nd.signal.heads.length) {
      const sig = nd.signal;
      sig.enabled = sd.enabled !== false;
      sig.rightOnRed = sd.rightOnRed !== false;
      sig.protectedLeft = !!sd.protectedLeft;
      sig.leftModePolicy = sd.leftModePolicy || 'auto';
      sig.leftModeBySeg = Object.assign({}, sd.leftModeBySeg || {});
      sig.groupGreen = Array.isArray(sd.groupGreen) ? sd.groupGreen.slice() : [];
      sig.timingManual = !!sd.timingManual;
      sig.signalManual = !!sd.signalManual;
      sig.timing = timing;
      sig.overrides = overrides;
      if (typeof rebuildPhaseRing === 'function') rebuildPhaseRing(sig);
      const nPhases = (sig.phases && sig.phases.length) || 1;
      sig.phaseIndex = Math.max(0, Math.min((sd.phaseIndex || 0) | 0, nPhases - 1));
      sig.phaseT = Math.max(0, sd.phaseT || 0);
      sig._paintKey = null;
      for (let i = 0; i < sig.heads.length; i++) {
        sig.heads[i]._lit = undefined;
        sig.heads[i]._litForced = undefined;
      }
      if (typeof paintSignalLamps === 'function') {
        paintSignalLamps(sig, !sig.enabled || (typeof signalsEnabled !== 'undefined' && !signalsEnabled));
      }
      return;
    }

    // Map load stub — heads/phases rebuilt later by calculateCurves / syncJunctionSignals
    nd.signal = {
      enabled: sd.enabled !== false,
      rightOnRed: sd.rightOnRed !== false,
      protectedLeft: !!sd.protectedLeft,
      leftModePolicy: sd.leftModePolicy || 'auto',
      leftModeBySeg: Object.assign({}, sd.leftModeBySeg || {}),
      groupGreen: Array.isArray(sd.groupGreen) ? sd.groupGreen.slice() : [],
      timingManual: !!sd.timingManual,
      signalManual: !!sd.signalManual,
      timing,
      heads: [],
      groups: [],
      phases: [],
      phaseIndex: sd.phaseIndex || 0,
      phaseT: sd.phaseT || 0,
      overrides
    };
  });
}

function loadMapData(data, mapName) {
  if (!data || !Array.isArray(data.segments)) {
    setMapsStatus('Invalid map data');
    return false;
  }
  clearRoadNetwork();

  includeUturns = !!data.includeUturns;
  commonSense = data.commonSense !== false;
  applyMapSettingsUI();

  segments = data.segments.map(s => ({
    id: s.id,
    startNode: { x: s.startNode.x, y: s.startNode.y },
    endNode: { x: s.endNode.x, y: s.endNode.y },
    lanesIn: s.lanesIn,
    lanesOut: s.lanesOut,
    laneCount: s.laneCount != null ? s.laneCount : ((s.lanesIn || 0) + (s.lanesOut || 0)),
    stubInsetStart: s.stubInsetStart != null ? s.stubInsetStart : undefined,
    stubInsetEnd: s.stubInsetEnd != null ? s.stubInsetEnd : undefined,
    laneTurnsStart: s.laneTurnsStart ? Object.assign({}, s.laneTurnsStart) : {},
    laneTurnsEnd: s.laneTurnsEnd ? Object.assign({}, s.laneTurnsEnd) : {},
    laneExitsStart: s.laneExitsStart ? JSON.parse(JSON.stringify(s.laneExitsStart)) : {},
    laneExitsEnd: s.laneExitsEnd ? JSON.parse(JSON.stringify(s.laneExitsEnd)) : {},
    underpasses: Array.isArray(s.underpasses)
      ? s.underpasses.map(u => ({
        t0: u.t0, t1: u.t1, otherId: u.otherId, x: u.x, y: u.y
      }))
      : undefined,
    merge: s.merge ? JSON.parse(JSON.stringify(s.merge)) : undefined,
    lineElements: []
  }));

  const maxId = segments.reduce((m, s) => Math.max(m, s.id || 0), 0);
  segmentCounter = Math.max((data.segmentCounter || maxId + 1), maxId + 1);

  rebuildNodesFromSegments();
  applySavedSignals(data.signals);
  applySavedLaneTurns(data.laneTurns);
  applySavedApproachControls(data.approachControls);

  // Re-seed merge forced exits (in case an older map only stored merge tags)
  function reseedMergeExits() {
    const seenJoin = new Set();
    const seenTaper = new Set();
    segments.forEach(seg => {
      if (!seg.merge) return;
      // Zipper close-in (and legacy nose) live at a 3-leg merge junction
      if (seg.merge.role === 'taper' || seg.merge.role === 'ramp'
          || (seg.merge.role === 'accel' && seg.merge.zipper)) {
        const joinKey = getNodeKey(seg.endNode.x, seg.endNode.y);
        if (seenJoin.has(joinKey)) return;
        if (typeof getMergeJunction === 'function' && !getMergeJunction(joinKey)) return;
        seenJoin.add(joinKey);
        applyMergeJoinStubs(joinKey);
        applyMergeJunctionExits(joinKey);
      } else if (seg.merge.role === 'accel' && seg.merge.add && !seg.merge.zipper) {
        // Legacy widened-through accel: taper exits at the far 2-leg end
        [seg.startNode, seg.endNode].forEach(p => {
          const key = getNodeKey(p.x, p.y);
          if (seenTaper.has(key)) return;
          const nd = nodes.get(key);
          if (!nd || nd.count !== 2) return;
          const other = nd.segments.find(s => s !== seg);
          if (!other || (other.merge && isMergeDownRole(other.merge.role))) return;
          seenTaper.add(key);
          applyMergeTaperExits(key, seg, seg.merge.side);
        });
      }
    });
  }
  reseedMergeExits();

  segments.forEach(seg => redrawSegment(seg));
  nodes.forEach((nd, key) => {
    if (nodeHasLaneGraph(nd)) refreshJunctionVisuals(key);
  });

  // Re-apply after heads exist — rebuild can wipe timing greens / enabled via
  // autoConfigure + early disableSignalsForControls (heads were still empty).
  applySavedSignals(data.signals);
  if (data.signals && typeof data.signals === 'object') {
    Object.keys(data.signals).forEach(key => {
      const nd = nodes.get(key);
      if (nd && typeof disableSignalsForControls === 'function') {
        disableSignalsForControls(nd);
        if (typeof refreshJunctionControlSigns === 'function') {
          refreshJunctionControlSigns(key);
        }
      }
    });
  }

  if (typeof rebuildAllieGraph === 'function') rebuildAllieGraph();
  if (typeof importMapSpawners === 'function') importMapSpawners(data.spawners || []);
  if (typeof loadParking === 'function') {
    loadParking(data.parking || []);
    if (data.parkingCounter != null) parkingCounter = Math.max(parkingCounter, data.parkingCounter | 0);
  }
  if (typeof loadZones === 'function') {
    loadZones(data.zones || []);
    if (data.zoneCounter != null && typeof zoneCounter !== 'undefined') {
      zoneCounter = Math.max(zoneCounter, data.zoneCounter | 0);
    }
  }

  applySavedRefOverlay(data.refOverlay);

  currentMapName = mapName || data.name || null;
  const overlayNote = refOverlay.active ? ' · overlay' : '';
  setMapsStatus('Loaded · ' + segments.length + ' segments' + overlayNote + (currentMapName ? ' · ' + currentMapName : ''));
  return true;
}

function saveCurrentMap() {
  const nameInput = document.getElementById('map-name');
  const name = (nameInput && nameInput.value.trim()) || currentMapName;
  if (!name) {
    setMapsStatus('Enter a map name first');
    return;
  }
  const store = readMapsStore();
  store.maps[name] = serializeCurrentMap(name);
  store.lastLoaded = name;
  writeMapsStore(store);
  currentMapName = name;
  refreshMapListUI(name);
  setMapsStatus('Saved · ' + name);
}

function loadSelectedMap() {
  const sel = document.getElementById('map-list');
  const name = sel && sel.value;
  if (!name) {
    setMapsStatus('No map selected');
    return;
  }
  const store = readMapsStore();
  const data = store.maps[name];
  if (!data) {
    setMapsStatus('Map not found');
    refreshMapListUI();
    return;
  }
  if (loadMapData(data, name)) {
    store.lastLoaded = name;
    writeMapsStore(store);
    refreshMapListUI(name);
    const nameInput = document.getElementById('map-name');
    if (nameInput) nameInput.value = name;
  }
}

function deleteSelectedMap() {
  const sel = document.getElementById('map-list');
  const name = sel && sel.value;
  if (!name) return;
  const store = readMapsStore();
  if (!store.maps[name]) return;
  delete store.maps[name];
  if (store.lastLoaded === name) store.lastLoaded = null;
  if (currentMapName === name) currentMapName = null;
  writeMapsStore(store);
  refreshMapListUI();
  setMapsStatus('Deleted · ' + name);
}

function newBlankMap() {
  if (segments.length && !confirm('Clear the current road layout?')) return;
  loadMapData({
    version: 1,
    name: 'Blank',
    includeUturns: false,
    commonSense: true,
    segmentCounter: 1,
    segments: [],
    signals: {},
    spawners: []
  }, null);
  currentMapName = null;
  const nameInput = document.getElementById('map-name');
  if (nameInput) nameInput.value = '';
  setMapsStatus('New blank map');
}

function exportMapFile() {
  const nameInput = document.getElementById('map-name');
  const name = (nameInput && nameInput.value.trim()) || currentMapName || 'traffic-map';
  const data = serializeCurrentMap(name);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace(/[^\w\-]+/g, '_') + '.json';
  a.click();
  URL.revokeObjectURL(url);
  setMapsStatus('Exported · ' + name + '.json');
}

function importMapFile(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      const name = data.name || file.name.replace(/\.json$/i, '');
      if (loadMapData(data, name)) {
        const nameInput = document.getElementById('map-name');
        if (nameInput) nameInput.value = name;
        refreshMapListUI(name);
        setMapsStatus('Imported · ' + name);
      }
    } catch (e) {
      setMapsStatus('Import failed — invalid JSON');
    }
  };
  reader.readAsText(file);
}
