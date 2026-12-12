// Owns: post-module boot (map list, overlays, prefs, auto-load last map)
// Expects: all sim modules loaded

refreshMapListUI();
updateRefOverlayUI();
refreshTrafficStateListUI();

if (typeof refreshSignalVisibilityUI === 'function') refreshSignalVisibilityUI();
if (typeof refreshLaneGraphColorUI === 'function') refreshLaneGraphColorUI();
if (typeof refreshAllSignalOpacities === 'function') refreshAllSignalOpacities();

(function syncSignalsMasterUI() {
  if (typeof signalsEnabled === 'undefined') return;
  const btn = document.getElementById('btn-signals');
  if (!btn) return;
  btn.textContent = signalsEnabled ? 'On' : 'Off';
  btn.classList.toggle('active', !!signalsEnabled);
})();

(function tryAutoLoadLastMap() {
  const store = readMapsStore();
  if (store.lastLoaded && store.maps[store.lastLoaded]) {
    loadMapData(store.maps[store.lastLoaded], store.lastLoaded);
    refreshMapListUI(store.lastLoaded);
    const nameInput = document.getElementById('map-name');
    if (nameInput) nameInput.value = store.lastLoaded;
  }
})();

resizeSimCanvas();
