/* Analog mock UI — tools, drive dock, FF, overlays. No simulator. */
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

  var state = {
    tool: null,
    speed: 1,
    paused: false,
    simSec: 0,
    advIn: 1,
    advOut: 2,
    skipSec: 3
  };

  var strip = document.getElementById('strip');
  var driveDock = document.getElementById('drive-dock');
  var driveHud = document.getElementById('drive-hud');
  var zoneHud = document.getElementById('zone-hud');
  var parkingHud = document.getElementById('parking-hud');
  var modeLabel = document.getElementById('mode-label');
  var modeDot = document.getElementById('mode-dot');
  var clockEl = document.getElementById('clock-time');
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

  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  /* ---- Tips ---- */
  function hideTip() {
    clearTimeout(tipTimer);
    tipEl.classList.remove('show');
    tipEl.hidden = true;
  }

  function showTip(text, x, y) {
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

  /* ---- Clock ---- */
  function formatClock(sec) {
    var s = ((sec % 86400) + 86400) % 86400;
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var am = h < 12;
    var h12 = h % 12 || 12;
    return h12 + ':' + String(m).padStart(2, '0') + (am ? 'a' : 'p');
  }

  function paintClock() {
    clockEl.textContent = formatClock(state.simSec);
  }

  setInterval(function () {
    if (state.paused) return;
    state.simSec += state.speed;
    paintClock();
  }, 1000);

  function setPaused(p) {
    state.paused = p;
    var btn = document.getElementById('btn-pause');
    var dock = document.getElementById('dock-sim-pause');
    btn.classList.toggle('on', p);
    btn.setAttribute('aria-pressed', p ? 'true' : 'false');
    btn.setAttribute('data-tip', p ? 'Resume' : 'Pause');
    btn.innerHTML = p
      ? '<svg class="ico ico-sm"><use href="#i-play"/></svg>'
      : '<svg class="ico ico-sm"><use href="#i-pause"/></svg>';
    if (dock) {
      dock.textContent = p ? 'Resume' : 'Pause';
      dock.classList.toggle('on', p);
    }
  }

  document.getElementById('btn-pause').addEventListener('click', function () {
    setPaused(!state.paused);
  });
  document.getElementById('dock-sim-pause').addEventListener('click', function () {
    setPaused(!state.paused);
  });

  $$('.spd').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.speed = Number(btn.dataset.speed) || 1;
      $$('.spd').forEach(function (b) { b.classList.toggle('on', b === btn); });
    });
  });

  function skip(sec) {
    state.simSec += sec;
    paintClock();
    document.getElementById('btn-skip').textContent = '+' + (sec >= 60 ? (sec / 60) + 'min' : sec + 's');
  }

  document.getElementById('btn-skip').addEventListener('click', function () {
    skip(state.skipSec);
  });

  document.getElementById('ff-skip-caret').addEventListener('click', function (e) {
    e.stopPropagation();
    var menu = document.getElementById('ff-skip-menu');
    menu.hidden = !menu.hidden;
  });

  $$('#ff-skip-menu button').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      state.skipSec = Number(btn.dataset.sec) || 3;
      $$('#ff-skip-menu button').forEach(function (b) { b.classList.toggle('on', b === btn); });
      document.getElementById('btn-skip').textContent =
        state.skipSec >= 60 ? '+1min' : '+' + state.skipSec + 's';
      document.getElementById('ff-skip-menu').hidden = true;
    });
  });

  document.getElementById('ff-btn-clock').addEventListener('click', function (e) {
    e.stopPropagation();
    var row = document.getElementById('ff-minutes');
    row.hidden = !row.hidden;
    this.classList.toggle('on', !row.hidden);
  });

  document.getElementById('ff-minutes-go').addEventListener('click', function () {
    var n = Number(document.getElementById('ff-minutes-input').value) || 5;
    skip(n * 60);
  });

  document.getElementById('btn-sample-scrub').addEventListener('click', function (e) {
    e.stopPropagation();
    var scrub = document.getElementById('ff-scrub');
    var on = scrub.hidden;
    scrub.hidden = !on;
    this.classList.toggle('on', on);
    if (on) {
      var fill = document.getElementById('ff-scrub-fill');
      fill.style.width = '8%';
      var w = 8;
      var t = setInterval(function () {
        w += 7;
        fill.style.width = Math.min(w, 100) + '%';
        if (w >= 100) clearInterval(t);
      }, 120);
    }
  });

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
    document.getElementById('ff-skip-menu').hidden = true;
  }

  function toggleMenu(key) {
    var open = !menus[key].hidden;
    closeMenus();
    if (!open) {
      menus[key].hidden = false;
      if (menuBtns[key]) {
        menuBtns[key].classList.add('open');
        menuBtns[key].setAttribute('aria-expanded', 'true');
      }
    }
  }

  menuBtns.file.addEventListener('click', function (e) {
    e.stopPropagation();
    toggleMenu('file');
  });
  menuBtns.engine.addEventListener('click', function (e) {
    e.stopPropagation();
    toggleMenu('engine');
  });

  Object.keys(menus).forEach(function (k) {
    if (menus[k]) menus[k].addEventListener('click', function (e) { e.stopPropagation(); });
  });

  document.addEventListener('click', closeMenus);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      closeMenus();
      closeOverlays();
      setTool(null);
      hideTip();
    }
  });

  /* ---- Generic toggles ---- */
  $$('.tog, .opt, .scope-btn, .chip.switch, .zone-sw').forEach(function (btn) {
    if (btn.closest('.roads')) return;
    if (btn.dataset.tool) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var group = btn.closest('.opts, .scope, .strip-pane, .zone-swatches, .spawner-row');
      if (btn.dataset.park || btn.dataset.scope || btn.dataset.zone) {
        var key = btn.dataset.park ? '[data-park]' : btn.dataset.scope ? '[data-scope]' : '[data-zone]';
        $$(key, group || document).forEach(function (b) {
          b.classList.remove('on');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('on');
        btn.setAttribute('aria-pressed', 'true');
        if (btn.dataset.zone) {
          var meta = zoneHud.querySelector('.chip-meta');
          var names = { res: 'Residential', hires: 'High residential', com: 'Commercial', off: 'Office' };
          if (meta) meta.textContent = (names[btn.dataset.zone] || 'Zone') + ' · paint parcels';
        }
        return;
      }
      if (btn.classList.contains('cycle')) {
        var cycle = ['Off', 'Dim', 'On'];
        var i = cycle.indexOf(btn.textContent.trim());
        btn.textContent = cycle[(i + 1) % cycle.length];
        btn.classList.toggle('on', btn.textContent !== 'Off');
        return;
      }
      if (btn.classList.contains('switch')) {
        var on = !btn.classList.contains('on');
        btn.classList.toggle('on', on);
        btn.textContent = on ? 'On' : 'Off';
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        return;
      }
      btn.classList.toggle('on');
      btn.setAttribute('aria-pressed', btn.classList.contains('on') ? 'true' : 'false');
    });
  });

  $$('.chip.cycle').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var opts = btn.textContent.trim() === 'Auto' || btn.textContent.trim() === 'Prot' || btn.textContent.trim() === 'Perm'
        ? ['Auto', 'Prot', 'Perm']
        : ['Off', 'Dim', 'On'];
      var i = opts.indexOf(btn.textContent.trim());
      btn.textContent = opts[(i + 1) % opts.length];
      btn.classList.toggle('on', btn.textContent !== 'Off' && btn.textContent !== 'Auto');
    });
  });

  $$('.map-list li').forEach(function (li) {
    li.addEventListener('click', function () {
      $$('.map-list li').forEach(function (x) { x.classList.remove('on'); });
      li.classList.add('on');
      document.getElementById('map-name').textContent = li.textContent.trim();
    });
  });

  $$('.sliders input[type="range"]').forEach(function (input) {
    var span = input.parentElement.querySelector('span:last-child');
    var tip = input.parentElement.getAttribute('data-tip') || '';
    input.addEventListener('input', function () {
      span.textContent = tip === 'Rotate' ? input.value + '°' : input.value + '%';
    });
  });

  var indef = document.getElementById('spawner-indefinite');
  var durationInput = document.getElementById('spawner-duration');

  if (indef) {
    indef.addEventListener('change', function () {
      if (durationInput) durationInput.disabled = indef.checked;
    });
  }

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
      closeSpawnerMenus();
    });
  });

  function setAct(btn, on) {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function closeSpawnerMenus(except) {
    $$('.sp-menu').forEach(function (menu) {
      if (menu === except) return;
      menu.hidden = true;
      var row = menu.parentElement.querySelector('.sp-row');
      if (row) row.setAttribute('aria-expanded', 'false');
    });
  }

  ['btn-spawner-place', 'btn-ab-spawner'].forEach(function (id) {
    var btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener('click', function () {
      var turnOn = !btn.classList.contains('on');
      ['btn-spawner-place', 'btn-ab-spawner'].forEach(function (other) {
        var b = document.getElementById(other);
        if (b) setAct(b, false);
      });
      if (turnOn) setAct(btn, true);
    });
  });

  function refreshSpawnerEmpty() {
    var list = document.getElementById('spawner-list');
    var empty = document.getElementById('spawner-empty');
    if (!list || !empty) return;
    empty.hidden = !!list.querySelector('.spawner-card');
  }

  document.getElementById('spawner-list').addEventListener('click', function (e) {
    var row = e.target.closest('.sp-row');
    var pause = e.target.closest('[data-spawner-pause]');
    var remove = e.target.closest('[data-spawner-remove]');
    if (row) {
      var menu = row.parentElement.querySelector('.sp-menu');
      var open = menu.hidden;
      closeSpawnerMenus(open ? menu : null);
      menu.hidden = !open;
      row.setAttribute('aria-expanded', open ? 'true' : 'false');
      return;
    }
    if (pause) {
      var card = pause.closest('.spawner-card');
      var stateEl = card.querySelector('.sp-state');
      var paused = !card.classList.contains('is-paused');
      card.classList.toggle('is-paused', paused);
      if (stateEl) stateEl.textContent = paused ? 'Paused' : 'Running';
      pause.textContent = paused ? 'Resume' : 'Pause';
      return;
    }
    if (remove) {
      remove.closest('.spawner-card').remove();
      refreshSpawnerEmpty();
    }
  });

  driveDock.addEventListener('click', function (e) {
    if (!e.target.closest('.spawner-card')) closeSpawnerMenus();
  });

  var pauseAll = document.getElementById('btn-spawners-pause');
  if (pauseAll) {
    pauseAll.addEventListener('click', function () {
      var cards = $$('.spawner-card');
      if (!cards.length) return;
      var anyRunning = cards.some(function (c) { return !c.classList.contains('is-paused'); });
      cards.forEach(function (card) {
        card.classList.toggle('is-paused', anyRunning);
        var stateEl = card.querySelector('.sp-state');
        var btn = card.querySelector('[data-spawner-pause]');
        if (stateEl) stateEl.textContent = anyRunning ? 'Paused' : 'Running';
        if (btn) btn.textContent = anyRunning ? 'Resume' : 'Pause';
      });
      pauseAll.textContent = anyRunning ? 'Resume all' : 'Pause all';
    });
  }

  var clearCars = document.getElementById('btn-clear-cars');
  if (clearCars) {
    clearCars.addEventListener('click', function () {
      var n = document.getElementById('dock-car-count');
      var sb = document.getElementById('sb-cars');
      if (n) n.textContent = '0';
      if (sb) sb.textContent = '0';
    });
  }
  var clearSpawners = document.getElementById('btn-clear-spawners');
  if (clearSpawners) {
    clearSpawners.addEventListener('click', function () {
      $$('.spawner-card').forEach(function (card) { card.remove(); });
      refreshSpawnerEmpty();
      if (pauseAll) pauseAll.textContent = 'Pause all';
    });
  }

  /* ---- Tools ---- */
  function hideModeChips() {
    driveHud.hidden = true;
    zoneHud.hidden = true;
    parkingHud.hidden = true;
  }

  function setTool(name) {
    if (state.tool === name) name = null;
    state.tool = name;

    $$('.tool').forEach(function (btn) {
      var on = btn.dataset.tool === name;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    var meta = name ? TOOL_META[name] : null;
    modeLabel.textContent = meta ? meta.label : 'View';
    if (meta) modeDot.setAttribute('data-c', meta.color);
    else modeDot.removeAttribute('data-c');

    hideModeChips();
    driveDock.hidden = true;
    document.body.classList.remove('drive-open', 'strip-open');

    var paneName = meta && meta.pane;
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
      $$('.strip-pane').forEach(function (p) { p.hidden = true; });
    }

    if (name === 'drive') {
      driveDock.hidden = false;
      driveHud.hidden = false;
      document.body.classList.add('drive-open');
    } else if (name === 'zone') {
      zoneHud.hidden = false;
      menus.zone.hidden = false;
    } else if (name === 'parking') {
      parkingHud.hidden = false;
    }

    if (name !== 'zone') menus.zone.hidden = true;
  }

  $$('.tool').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      closeMenus();
      setTool(btn.dataset.tool);
    });
  });

  function roadLaneWidthClass(total) {
    if (total <= 1) return 'w22';
    if (total === 2) return 'w16';
    if (total === 3) return 'w14';
    return 'w12';
  }

  function buildRoadArtHtml(lanesIn, lanesOut) {
    var inN = Math.max(0, lanesIn | 0);
    var outN = Math.max(0, lanesOut | 0);
    if (inN + outN === 0) outN = 1;
    var total = inN + outN;
    var w = roadLaneWidthClass(total);
    var twoWay = inN > 0 && outN > 0;
    var tint = twoWay;
    var parts = ['<i class="curb"></i>', '<i class="walk"></i>'];
    var i;

    for (i = 0; i < inN; i++) {
      if (i > 0) parts.push('<i class="dash"></i>');
      parts.push(
        '<i class="asphalt ' + (tint ? 'enter ' : '') + w + '"><b class="arrow flip"></b></i>'
      );
    }

    if (twoWay) {
      parts.push(inN >= 2 && outN >= 2 ? '<i class="median"></i>' : '<i class="yellow"></i>');
    }

    for (i = 0; i < outN; i++) {
      if (i > 0) parts.push('<i class="dash"></i>');
      parts.push(
        '<i class="asphalt ' + (tint ? 'exit ' : '') + w + '"><b class="arrow"></b></i>'
      );
    }

    parts.push('<i class="walk"></i>', '<i class="curb"></i>');
    return parts.join('');
  }

  function refreshCustomRoadPreview() {
    var html = buildRoadArtHtml(state.advIn, state.advOut);
    var preview = document.getElementById('custom-preview');
    if (preview) preview.innerHTML = html;
    var customBtn = document.querySelector('.road[data-preset="custom"] .road-art');
    if (customBtn) customBtn.innerHTML = html;
  }

  $$('.road').forEach(function (btn) {
    btn.addEventListener('click', function () {
      $$('.road').forEach(function (r) { r.classList.remove('active'); });
      btn.classList.add('active');
      document.getElementById('custom-step').hidden = btn.dataset.preset !== 'custom';
      if (btn.dataset.preset === 'custom') refreshCustomRoadPreview();
    });
  });

  $$('.step').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var dir = btn.dataset.dir;
      var d = Number(btn.dataset.d);
      if (dir === 'in') {
        state.advIn = Math.max(0, Math.min(6, state.advIn + d));
        if (state.advIn + state.advOut === 0) state.advOut = 1;
        document.getElementById('adv-in').textContent = state.advIn;
      } else {
        state.advOut = Math.max(0, Math.min(6, state.advOut + d));
        if (state.advIn + state.advOut === 0) state.advIn = 1;
        document.getElementById('adv-out').textContent = state.advOut;
      }
      refreshCustomRoadPreview();
    });
  });

  refreshCustomRoadPreview();

  /* ---- Overlays ---- */
  function closeOverlays() {
    document.getElementById('card-car').hidden = true;
    document.getElementById('card-signal').hidden = true;
    document.getElementById('car-control-hud').hidden = true;
    document.getElementById('drive-toast').hidden = true;
    document.getElementById('btn-sample-car').classList.remove('on');
    document.getElementById('btn-sample-signal').classList.remove('on');
    document.getElementById('btn-sample-control').classList.remove('on');
    document.getElementById('btn-sample-toast').classList.remove('on');
  }

  function toggleOverlay(id, btn) {
    var el = document.getElementById(id);
    var open = el.hidden;
    if (id !== 'drive-toast') {
      document.getElementById('card-car').hidden = true;
      document.getElementById('card-signal').hidden = true;
      document.getElementById('car-control-hud').hidden = true;
      document.getElementById('btn-sample-car').classList.remove('on');
      document.getElementById('btn-sample-signal').classList.remove('on');
      document.getElementById('btn-sample-control').classList.remove('on');
    }
    if (open) {
      el.hidden = false;
      if (btn) btn.classList.add('on');
    } else {
      el.hidden = true;
      if (btn) btn.classList.remove('on');
    }
  }

  document.getElementById('btn-sample-car').addEventListener('click', function (e) {
    e.stopPropagation();
    toggleOverlay('card-car', this);
  });
  document.getElementById('btn-sample-signal').addEventListener('click', function (e) {
    e.stopPropagation();
    toggleOverlay('card-signal', this);
  });
  document.getElementById('btn-sample-control').addEventListener('click', function (e) {
    e.stopPropagation();
    toggleOverlay('car-control-hud', this);
  });
  document.getElementById('btn-sample-toast').addEventListener('click', function (e) {
    e.stopPropagation();
    var toast = document.getElementById('drive-toast');
    toast.hidden = !toast.hidden;
    this.classList.toggle('on', !toast.hidden);
    if (!toast.hidden) {
      setTimeout(function () {
        toast.hidden = true;
        document.getElementById('btn-sample-toast').classList.remove('on');
      }, 2200);
    }
  });

  document.getElementById('btn-control-car').addEventListener('click', function (e) {
    e.stopPropagation();
    document.getElementById('car-control-hud').hidden = false;
    document.getElementById('btn-sample-control').classList.add('on');
  });

  document.getElementById('cc-exit').addEventListener('click', function (e) {
    e.stopPropagation();
    document.getElementById('car-control-hud').hidden = true;
    document.getElementById('btn-sample-control').classList.remove('on');
  });

  document.getElementById('co-why-btn').addEventListener('click', function (e) {
    e.stopPropagation();
    var why = document.getElementById('co-why');
    why.hidden = !why.hidden;
  });

  $$('[data-close]').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var id = btn.getAttribute('data-close');
      if (id) document.getElementById(id).hidden = true;
      closeOverlays();
    });
  });

  ['card-car', 'card-signal', 'car-control-hud', 'drive-dock'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('click', function (e) { e.stopPropagation(); });
  });

  paintClock();
})();
