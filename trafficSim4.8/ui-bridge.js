/* ui-bridge — mock chrome wiring for trafficSim 4.8 (no mock clock/physics). */
(function () {
  var TOOL_META = {
    build:   { label: 'Build',   color: 'go',    pane: 'build' },
    upgrade: { label: 'Upgrade', color: 'warn',  pane: 'build' },
    inset:   { label: 'Inset',   color: 'info',  pane: null },
    delete:  { label: 'Delete',  color: 'danger', pane: 'delete' },
    parking: { label: 'Parking', color: 'park',  pane: 'parking' },
    zone:    { label: 'Zone',    color: 'warn',  pane: null },
    drive:   { label: 'Drive',   color: 'info',  pane: null }
  };

  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  var strip = document.getElementById('strip');
  var driveDock = document.getElementById('drive-dock');
  var modeLabel = document.getElementById('mode-label');
  var modeDot = document.getElementById('mode-dot');
  var tipEl = document.getElementById('tip');
  var tipTimer = null;

  var menus = {
    file: document.getElementById('menu-file'),
    engine: document.getElementById('menu-engine'),
    zone: document.getElementById('menu-zone')
  };
  var menuBtns = {
    file: document.getElementById('btn-file'),
    engine: document.getElementById('btn-engine')
  };

  /* ---- Tips ---- */
  function hideTip() {
    clearTimeout(tipTimer);
    if (!tipEl) return;
    tipEl.classList.remove('show');
    tipEl.hidden = true;
  }

  function showTip(text, x, y) {
    if (!tipEl) return;
    tipEl.textContent = text;
    tipEl.hidden = false;
    var pad = 8;
    var tw = tipEl.offsetWidth || 80;
    var th = tipEl.offsetHeight || 22;
    tipEl.style.left = Math.min(window.innerWidth - tw - pad, Math.max(pad, x - tw / 2)) + 'px';
    tipEl.style.top = (y - th - 10 < pad ? y + 16 : y - th - 10) + 'px';
    tipEl.classList.add('show');
  }

  document.addEventListener('pointerover', function (e) {
    var el = e.target.closest('[data-tip]');
    if (!el) return;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(function () {
      var r = el.getBoundingClientRect();
      showTip(el.getAttribute('data-tip'), r.left + r.width / 2, r.top);
    }, 280);
  });
  document.addEventListener('pointerout', function (e) {
    if (e.target.closest('[data-tip]')) hideTip();
  });
  document.addEventListener('pointerdown', hideTip);

  /* ---- Menus ---- */
  function closeMenus() {
    Object.keys(menus).forEach(function (k) {
      if (!menus[k]) return;
      menus[k].hidden = true;
      if (menuBtns[k]) {
        menuBtns[k].classList.remove('open');
        menuBtns[k].setAttribute('aria-expanded', 'false');
      }
    });
    if (typeof closeFfMenus === 'function') closeFfMenus();
  }

  function toggleMenu(key) {
    var open = menus[key] && !menus[key].hidden;
    closeMenus();
    if (!open && menus[key]) {
      menus[key].hidden = false;
      if (menuBtns[key]) {
        menuBtns[key].classList.add('open');
        menuBtns[key].setAttribute('aria-expanded', 'true');
      }
    }
  }

  if (menuBtns.file) {
    menuBtns.file.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleMenu('file');
    });
  }
  if (menuBtns.engine) {
    menuBtns.engine.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleMenu('engine');
    });
  }

  Object.keys(menus).forEach(function (k) {
    if (menus[k]) menus[k].addEventListener('click', function (e) { e.stopPropagation(); });
  });

  document.addEventListener('click', function () {
    closeMenus();
  });

  /* ---- Drive dock tabs ---- */
  $$('[data-dock-tab]').forEach(function (tab) {
    tab.addEventListener('click', function () {
      var name = tab.dataset.dockTab;
      $$('[data-dock-tab]').forEach(function (t) {
        var on = t === tab;
        t.classList.toggle('on', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $$('[data-dock-pane]').forEach(function (pane) {
        pane.hidden = pane.dataset.dockPane !== name;
      });
    });
  });

  /* ---- File menu tabs: Maps / Traffic / Trace ---- */
  $$('#menu-file [data-file-tab]').forEach(function (tab) {
    tab.addEventListener('click', function (e) {
      e.stopPropagation();
      var name = tab.dataset.fileTab;
      $$('#menu-file [data-file-tab]').forEach(function (t) {
        var on = t === tab;
        t.classList.toggle('on', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $$('#menu-file [data-file-pane]').forEach(function (pane) {
        pane.hidden = pane.dataset.filePane !== name;
      });
    });
  });

  /* ---- Zone swatches (radio) ---- */
  $$('#menu-zone .zone-mode-btn, #menu-zone .zone-sw').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      $$('#menu-zone .zone-mode-btn, #menu-zone .zone-sw').forEach(function (b) {
        b.classList.remove('on', 'active');
      });
      btn.classList.add('on', 'active');
      if (typeof setZoneType === 'function' && btn.dataset.zone) {
        setZoneType(btn.dataset.zone, true);
      }
    });
  });

  /* ---- Sync chrome from live mode flags ---- */
  function currentToolName() {
    if (typeof driveMode !== 'undefined' && driveMode) return 'drive';
    if (typeof zoneMode !== 'undefined' && zoneMode) return 'zone';
    if (typeof parkingMode !== 'undefined' && parkingMode) return 'parking';
    if (typeof upgradeMode !== 'undefined' && upgradeMode) return 'upgrade';
    if (typeof deleteMode !== 'undefined' && deleteMode) return 'delete';
    if (typeof approachInsetEdit !== 'undefined' && approachInsetEdit) return 'inset';
    if (typeof buildMode !== 'undefined' && buildMode) return 'build';
    return null;
  }

  function syncMockChrome() {
    var name = currentToolName();
    var meta = name ? TOOL_META[name] : null;

    $$('.tool').forEach(function (btn) {
      var on = btn.dataset.tool === name;
      btn.classList.toggle('on', on);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    if (modeLabel) modeLabel.textContent = meta ? meta.label : 'View';
    if (modeDot) {
      if (meta) modeDot.setAttribute('data-c', meta.color);
      else modeDot.removeAttribute('data-c');
    }

    if (driveDock) {
      driveDock.hidden = name !== 'drive';
      document.body.classList.toggle('drive-open', name === 'drive');
    }

    var paneName = meta && meta.pane;
    if (strip) {
      if (paneName) {
        strip.hidden = false;
        document.body.classList.add('strip-open');
        $$('.strip-pane').forEach(function (p) {
          p.hidden = p.dataset.pane !== paneName;
        });
        var upScope = document.getElementById('upgrade-scope');
        if (upScope) upScope.hidden = name !== 'upgrade';
      } else {
        strip.hidden = true;
        document.body.classList.remove('strip-open');
        $$('.strip-pane').forEach(function (p) { p.hidden = true; });
      }
      syncCurveNub(paneName);
    }

    if (menus.zone) {
      menus.zone.hidden = name !== 'zone';
    }

    var custom = document.getElementById('custom-step');
    var advBtn = document.getElementById('btn-advanced');
    if (custom && advBtn) {
      custom.hidden = !advBtn.classList.contains('active');
    }

    var nameInput = document.getElementById('map-name');
    var nameLabel = document.getElementById('map-name-label');
    if (nameInput && nameLabel && nameInput.value) {
      nameLabel.textContent = nameInput.value;
    }

    // Layer bar active states (best-effort from button classes already set by handlers)
    $$('#view-bar .tog').forEach(function (btn) {
      btn.classList.toggle('on', btn.classList.contains('active'));
      btn.setAttribute('aria-pressed', btn.classList.contains('active') ? 'true' : 'false');
    });

    updateStatusCounts();
  }

  function updateStatusCounts() {
    var sbRoads = document.getElementById('sb-roads');
    var sbJunc = document.getElementById('sb-junctions');
    var sbCars = document.getElementById('sb-cars');
    var sbZoom = document.getElementById('sb-zoom');
    if (sbRoads && typeof segments !== 'undefined') sbRoads.textContent = String(segments.length);
    if (sbJunc && typeof junctions !== 'undefined') sbJunc.textContent = String(junctions.length);
    if (sbCars && typeof cars !== 'undefined') sbCars.textContent = String(cars.length);
    if (sbZoom && typeof view !== 'undefined' && view && view.scale != null) {
      sbZoom.textContent = Math.round(view.scale * 100) + '%';
    }
  }

  // Build only: widen the left scoop into a mini bump for the curve-road option.
  function syncCurveNub(paneName) {
    var wing = document.getElementById('strip-wing-l');
    if (!wing) return;
    var show = paneName === 'build' && typeof buildMode !== 'undefined' && buildMode;
    wing.classList.toggle('nub', show);
    var fillet = wing.querySelector('.strip-fillet-l');
    if (fillet) fillet.setAttribute('viewBox', show ? '0 0 208 152' : '0 0 48 66');
  }

  window.syncMockChrome = syncMockChrome;
  window.updateStatusCounts = updateStatusCounts;

  // Hook common UI refresh points once globals exist
  function installHooks() {
    if (typeof updateRoadToolbar === 'function' && !updateRoadToolbar._mockPatched) {
      var orig = updateRoadToolbar;
      function wrapped() {
        var r = orig.apply(this, arguments);
        syncMockChrome();
        return r;
      }
      wrapped._mockPatched = true;
      updateRoadToolbar = wrapped;
      window.updateRoadToolbar = wrapped;
    }
    if (typeof updateCarCountUI === 'function' && !updateCarCountUI._mockPatched) {
      var origCount = updateCarCountUI;
      function wrappedCount() {
        var r = origCount.apply(this, arguments);
        var n = document.getElementById('car-count');
        var dock = document.getElementById('dock-car-count');
        var sb = document.getElementById('sb-cars');
        if (n && dock) dock.textContent = n.textContent;
        if (n && sb) sb.textContent = n.textContent;
        return r;
      }
      wrappedCount._mockPatched = true;
      updateCarCountUI = wrappedCount;
      window.updateCarCountUI = wrappedCount;
    }
    if (typeof toggleDriveMode === 'function' && !toggleDriveMode._mockPatched) {
      var origDrive = toggleDriveMode;
      function wrappedDrive() {
        var r = origDrive.apply(this, arguments);
        syncMockChrome();
        return r;
      }
      wrappedDrive._mockPatched = true;
      toggleDriveMode = wrappedDrive;
      window.toggleDriveMode = wrappedDrive;
    }
    syncMockChrome();
  }

  // Run after other scripts; also retry shortly for late patches
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(installHooks, 0);
      setTimeout(installHooks, 50);
    });
  } else {
    setTimeout(installHooks, 0);
    setTimeout(installHooks, 50);
  }

  // Periodic status (zoom / counts) — light
  setInterval(updateStatusCounts, 1000);

  // Sync map label when name input changes
  var mapName = document.getElementById('map-name');
  if (mapName) {
    mapName.addEventListener('input', function () {
      var lab = document.getElementById('map-name-label');
      if (lab) lab.textContent = mapName.value || 'Untitled';
    });
  }
})();
