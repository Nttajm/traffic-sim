// Owns: traffic-state panel UI, load screen, Apply Parking button
// Expects: exportTrafficState, importTrafficState, applyParkingToAllRoads, segments
// Exposes: applyParkingToMap, saveCurrentTrafficState, loadSelectedTrafficState,
//          deleteSelectedTrafficState, exportTrafficStateFile, importTrafficStateFile,
//          refreshTrafficStateListUI, showTrafficLoadScreen, hideTrafficLoadScreen

// ============================================================
// TRAFFIC STATE SAVE / LOAD
// ============================================================
const TRAFFIC_STATE_KEY = 'trafficSim4_1_traffic_states';

function setTrafficStateStatus(msg) {
  const el = document.getElementById('traffic-state-status');
  if (el) el.textContent = msg || '';
}

function readTrafficStateStore() {
  try {
    const raw = localStorage.getItem(TRAFFIC_STATE_KEY);
    if (!raw) return { states: {}, lastLoaded: null };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { states: {}, lastLoaded: null };
    if (!parsed.states || typeof parsed.states !== 'object') parsed.states = {};
    return parsed;
  } catch (e) {
    return { states: {}, lastLoaded: null };
  }
}

function writeTrafficStateStore(store) {
  localStorage.setItem(TRAFFIC_STATE_KEY, JSON.stringify(store));
}

function refreshTrafficStateListUI(selectName) {
  const store = readTrafficStateStore();
  const sel = document.getElementById('traffic-state-list');
  if (!sel) return;
  const names = Object.keys(store.states).sort((a, b) => a.localeCompare(b));
  sel.innerHTML = names.length
    ? names.map(n => '<option value="' + n.replace(/"/g, '&quot;') + '">' + n + '</option>').join('')
    : '<option value="">(no saved states)</option>';
  const pick = selectName || store.lastLoaded || names[0] || '';
  if (pick && names.includes(pick)) sel.value = pick;
  const nameInput = document.getElementById('traffic-state-name');
  if (nameInput && !nameInput.value && pick) nameInput.value = pick;
}

function showTrafficLoadScreen(pct, info, title) {
  const screen = document.getElementById('traffic-load-screen');
  const fill = document.getElementById('tls-fill');
  const infoEl = document.getElementById('tls-info');
  const pctEl = document.getElementById('tls-pct');
  const titleEl = document.getElementById('tls-title');
  if (!screen) return;
  screen.classList.add('visible');
  const p = Math.max(0, Math.min(1, pct || 0));
  if (fill) fill.style.width = (p * 100).toFixed(1) + '%';
  if (infoEl && info) infoEl.textContent = info;
  if (pctEl) pctEl.textContent = Math.round(p * 100) + '%';
  if (titleEl && title) titleEl.textContent = title;
}

function hideTrafficLoadScreen() {
  const screen = document.getElementById('traffic-load-screen');
  if (screen) screen.classList.remove('visible');
}

let applyParkingBusy = false;
async function applyParkingToMap() {
  if (applyParkingBusy) return;
  if (typeof applyParkingToAllRoads !== 'function') {
    setMapsStatus('Parking tool not ready');
    return;
  }
  if (!segments || !segments.length) {
    setMapsStatus('No roads to park');
    return;
  }
  applyParkingBusy = true;
  showTrafficLoadScreen(0, 'Starting optimization…', 'APPLY PARKING');
  try {
    const result = await applyParkingToAllRoads((pct, info) => {
      showTrafficLoadScreen(pct, info, 'APPLY PARKING');
    });
    showTrafficLoadScreen(1, 'Ready · ' + result.spots + ' spots on ' + result.roads + ' roads', 'APPLY PARKING');
    await new Promise(r => setTimeout(r, 280));
    hideTrafficLoadScreen();
    const savedNote = currentMapName ? ' · saved to “' + currentMapName + '”' : ' · Save map to keep';
    setMapsStatus('Parking applied · ' + result.spots + ' spots · ' + result.roads
      + (result.eligible != null ? ' / ' + result.eligible : '') + ' roads'
      + (result.total ? ' · ' + result.total + ' checked' : '')
      + savedNote);
  } catch (err) {
    hideTrafficLoadScreen();
    setMapsStatus('Parking failed — ' + (err && err.message ? err.message : 'error'));
  } finally {
    applyParkingBusy = false;
  }
}

function saveCurrentTrafficState() {
  if (typeof exportTrafficState !== 'function') {
    setTrafficStateStatus('Engine not ready');
    return;
  }
  const nameInput = document.getElementById('traffic-state-name');
  const list = document.getElementById('traffic-state-list');
  let name = (nameInput && nameInput.value.trim()) || (list && list.value) || '';
  if (!name) {
    name = 'Traffic ' + new Date().toLocaleString();
    if (nameInput) nameInput.value = name;
  }
  const data = exportTrafficState();
  data.name = name;
  const store = readTrafficStateStore();
  store.states[name] = data;
  store.lastLoaded = name;
  try {
    writeTrafficStateStore(store);
  } catch (e) {
    setTrafficStateStatus('Save failed — storage full? Try Export instead');
    return;
  }
  refreshTrafficStateListUI(name);
  setTrafficStateStatus('Saved · ' + (data.cars ? data.cars.length : 0) + ' cars · '
    + (data.spawners ? data.spawners.length : 0) + ' spawners');
}

async function runTrafficStateLoad(data, label) {
  if (typeof importTrafficState !== 'function') {
    setTrafficStateStatus('Engine not ready');
    return false;
  }
  showTrafficLoadScreen(0, 'Starting load…', 'TRAFFIC STATE');
  try {
    const result = await importTrafficState(data, (pct, info) => {
      showTrafficLoadScreen(pct, info, 'TRAFFIC STATE');
    });
    // Brief hold on "Ready" so the bar reads complete
    showTrafficLoadScreen(1, 'Ready · ' + result.cars + ' cars loaded'
      + (result.skipped ? ' · ' + result.skipped + ' skipped' : ''), 'TRAFFIC STATE');
    await new Promise(r => setTimeout(r, 280));
    hideTrafficLoadScreen();
    setTrafficStateStatus('Loaded' + (label ? ' · ' + label : '') + ' · '
      + result.cars + ' cars'
      + (result.skipped ? ' · ' + result.skipped + ' skipped (route mismatch)' : ''));
    return true;
  } catch (err) {
    hideTrafficLoadScreen();
    setTrafficStateStatus('Load failed — ' + (err && err.message ? err.message : 'error'));
    return false;
  }
}

async function loadSelectedTrafficState() {
  const list = document.getElementById('traffic-state-list');
  const name = list && list.value;
  if (!name) {
    setTrafficStateStatus('Pick a saved state first');
    return;
  }
  const store = readTrafficStateStore();
  const data = store.states[name];
  if (!data) {
    setTrafficStateStatus('State not found');
    return;
  }
  const ok = await runTrafficStateLoad(data, name);
  if (ok) {
    store.lastLoaded = name;
    writeTrafficStateStore(store);
    const nameInput = document.getElementById('traffic-state-name');
    if (nameInput) nameInput.value = name;
    refreshTrafficStateListUI(name);
  }
}

function deleteSelectedTrafficState() {
  const list = document.getElementById('traffic-state-list');
  const name = list && list.value;
  if (!name) {
    setTrafficStateStatus('Pick a state to delete');
    return;
  }
  const store = readTrafficStateStore();
  if (!store.states[name]) return;
  delete store.states[name];
  if (store.lastLoaded === name) store.lastLoaded = null;
  writeTrafficStateStore(store);
  refreshTrafficStateListUI();
  setTrafficStateStatus('Deleted · ' + name);
}

function exportTrafficStateFile() {
  if (typeof exportTrafficState !== 'function') return;
  const nameInput = document.getElementById('traffic-state-name');
  const list = document.getElementById('traffic-state-list');
  const name = (nameInput && nameInput.value.trim()) || (list && list.value) || 'traffic-state';
  const data = exportTrafficState();
  data.name = name;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[^\w\-]+/g, '_') + '.traffic.json';
  a.click();
  URL.revokeObjectURL(a.href);
  setTrafficStateStatus('Exported · ' + name);
}

function importTrafficStateFile(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || data.kind !== 'trafficState') {
        setTrafficStateStatus('Import failed — not a traffic state file');
        return;
      }
      const name = data.name || file.name.replace(/\.json$/i, '') || 'Imported state';
      data.name = name;
      const store = readTrafficStateStore();
      store.states[name] = data;
      store.lastLoaded = name;
      writeTrafficStateStore(store);
      refreshTrafficStateListUI(name);
      const nameInput = document.getElementById('traffic-state-name');
      if (nameInput) nameInput.value = name;
      await runTrafficStateLoad(data, name);
    } catch (e) {
      setTrafficStateStatus('Import failed — invalid JSON');
    }
  };
  reader.readAsText(file);
}
