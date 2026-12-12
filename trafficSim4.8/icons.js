/* Shared SVG icon set — solid analog marks, 24×24 */
(function () {
  var F = 'fill="currentColor"';
  var S = 'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"';

  var ICONS = {
    folder: '<path ' + F + ' d="M3.5 6.5A1.5 1.5 0 015 5h4.2l1.4 1.6H19a1.5 1.5 0 011.5 1.5V18a1.5 1.5 0 01-1.5 1.5H5A1.5 1.5 0 013.5 18V6.5z"/>',
    save: '<path ' + F + ' d="M5 3.5h10.2L20.5 8.8V20a1.5 1.5 0 01-1.5 1.5H5A1.5 1.5 0 013.5 20V5A1.5 1.5 0 015 3.5zm2 0V9h8V3.5H7zm1 11.5v5h8v-5H8z"/>',
    load: '<path ' + S + ' d="M12 4v11"/><path ' + S + ' d="M7.5 11.5L12 16l4.5-4.5"/><path ' + S + ' d="M4.5 19.5h15"/>',
    import: '<path ' + S + ' d="M4.5 14.5V18a1.5 1.5 0 001.5 1.5h12a1.5 1.5 0 001.5-1.5v-3.5"/><path ' + S + ' d="M12 4v11"/><path ' + S + ' d="M7.5 11.5L12 16l4.5-4.5"/>',
    export: '<path ' + S + ' d="M12 15V4"/><path ' + S + ' d="M7.5 8.5L12 4l4.5 4.5"/><path ' + S + ' d="M4.5 19.5h15"/>',
    restore: '<path ' + S + ' d="M7.5 8.5A6 6 0 1112 18"/><path ' + S + ' d="M7.5 4.5v4h4"/>',
    plus: '<path ' + S + ' d="M12 5v14M5 12h14" stroke-width="2"/>',
    trash: '<path ' + S + ' d="M4.5 7h15"/><path ' + S + ' d="M9.5 7V5h5v2"/><path ' + S + ' d="M7 7l1 13h8l1-13"/><path ' + S + ' d="M10 11v5M14 11v5"/>',
    road: '<path ' + S + ' d="M8 3.5L5 20.5M16 3.5l3 17"/><path ' + F + ' d="M11.2 5h1.6v2.2h-1.6zm0 4.2h1.6v2.2h-1.6zm0 4.2h1.6v2.2h-1.6zm0 4.2h1.6v2.2h-1.6z"/>',
    // Curving road: concentric quarter-turn rails + dashed center (build curve tool)
    curve: [
      '<path ' + S + ' d="M5.5 18.5A13 13 0 0 1 18.5 5.5"/>',
      '<path ' + S + ' d="M5.5 12.5A7 7 0 0 1 12.5 5.5"/>',
      '<path fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-dasharray="1.55 1.45" d="M5.5 15.5A10 10 0 0 1 15.5 5.5"/>'
    ].join(''),
    upgrade: '<path ' + S + ' d="M12 18.5V6"/><path ' + S + ' d="M7 11l5-5 5 5"/><path ' + S + ' d="M5 20.5h14"/>',
    inset: '<path ' + S + ' d="M12 3.5v17"/><path ' + S + ' d="M8 7.5l4-4 4 4"/><path ' + S + ' d="M8 16.5l4 4 4-4"/>',
    car: '<path ' + S + ' d="M5 15.2l1.2-3.8A2 2 0 018.1 10h7.8a2 2 0 011.9 1.4l1.2 3.8"/><rect x="4" y="14.8" width="16" height="4.2" rx="1.4" ' + F + '/><circle cx="8" cy="17" r="1.15" fill="#1a1a1a"/><circle cx="16" cy="17" r="1.15" fill="#1a1a1a"/>',
    engine: '<circle cx="12" cy="12" r="3" ' + F + '/><path ' + S + ' d="M12 3.2v2.4M12 18.4v2.4M3.2 12h2.4M18.4 12h2.4M5.9 5.9l1.7 1.7M16.4 16.4l1.7 1.7M5.9 18.1l1.7-1.7M16.4 7.6l1.7-1.7"/>',
    // Lane stem + turn arrows: left #b98bff · straight #3fa7ff · right #ff9d4d
    graph: [
      '<rect x="9" y="13" width="6" height="8.5" rx="1.2" fill="#3a3f4a"/>',
      '<path fill="none" stroke="#e8ecf4" stroke-width="1" stroke-linecap="round" stroke-dasharray="1.6 1.35" d="M12 14.2v6.5"/>',
      '<circle cx="12" cy="12.9" r="2" fill="#2ecc71" stroke="#0a0d12" stroke-width="0.6"/>',
      '<path fill="none" stroke="#b98bff" stroke-width="1.85" stroke-linecap="round" d="M12 12.4C9.4 9.8 7 7 5.2 4.4"/>',
      '<path fill="#b98bff" d="M3.55 5.15l1.55-2.55 2.35 1.55z"/>',
      '<path fill="none" stroke="#3fa7ff" stroke-width="1.9" stroke-linecap="round" d="M12 12.3V3.9"/>',
      '<path fill="#3fa7ff" d="M9.7 5.15L12 2.45l2.3 2.7z"/>',
      '<path fill="none" stroke="#ff9d4d" stroke-width="1.85" stroke-linecap="round" d="M12 12.4C14.6 9.8 17 7 18.8 4.4"/>',
      '<path fill="#ff9d4d" d="M20.45 5.15l-1.55-2.55-2.35 1.55z"/>'
    ].join(''),
    signal: '<rect x="8.2" y="2.8" width="7.6" height="18.4" rx="2.2" ' + F + '/><circle cx="12" cy="8" r="1.5" fill="#c96b5f"/><circle cx="12" cy="12" r="1.5" fill="#c9b25a"/><circle cx="12" cy="16" r="1.5" fill="#6bab7e"/>',
    // Stem + L/straight/R fork (path edit)
    paths: [
      '<path ' + S + ' d="M12 20.5V12"/>',
      '<path ' + S + ' d="M12 12C12 8.5 9 6 5.2 6H3.5"/>',
      '<path ' + S + ' d="M12 12V3.5"/>',
      '<path ' + S + ' d="M12 12C12 8.5 15 6 18.8 6H20.5"/>',
      '<path ' + F + ' d="M3.5 3.85L1.2 6l2.3 2.15z"/>',
      '<path ' + F + ' d="M9.7 5.2L12 2.5l2.3 2.7z"/>',
      '<path ' + F + ' d="M20.5 3.85L22.8 6l-2.3 2.15z"/>'
    ].join(''),
    congestion: '<path ' + S + ' d="M4 7.2h16M4 12h12M4 16.8h7" stroke-width="2.1"/>',
    'lc-window': '<path ' + S + ' d="M5 6.5v11M19 6.5v11"/><path ' + S + ' d="M5 6.5h3M19 6.5h-3M5 17.5h3M19 17.5h-3"/><path ' + S + ' d="M9.5 12h5" stroke-width="2"/>',
    clock: '<circle cx="12" cy="12" r="8.2" ' + S + '/><path ' + S + ' d="M12 7.5V12l3.2 2.2"/>',
    check: '<circle cx="12" cy="12" r="8.2" ' + S + '/><path ' + S + ' d="M8 12.2l2.6 2.6L16.2 9" stroke-width="2"/>',
    grade: '<path ' + S + ' d="M3.5 14.5h11.5"/><path ' + S + ' d="M15 7.5l5.5 5.5-5.5 5.5"/><path ' + S + ' d="M3.5 9.5h6" stroke-width="1.4" opacity=".55"/>',
    brush: '<path ' + F + ' d="M4.8 19.2l3.2-.9 9.2-9.2-2.4-2.4-9.2 9.2-.8 3.3zm11-12.8l2.2 2.2 1.3-1.3a1.5 1.5 0 000-2.1l-.1-.1a1.5 1.5 0 00-2.1 0l-1.3 1.3z"/>',
    whole: '<path ' + S + ' d="M4 12h16"/><path ' + S + ' d="M7.2 8.2L4 12l3.2 3.8"/><path ' + S + ' d="M16.8 8.2L20 12l-3.2 3.8"/>',
    spawn: '<circle cx="12" cy="12" r="7.2" ' + S + ' stroke-width="1.9"/><path ' + S + ' d="M12 8v8M8 12h8" stroke-width="2"/>',
    ab: '<circle cx="5.5" cy="12" r="2.6" ' + F + '/><circle cx="18.5" cy="12" r="2.6" ' + F + '/><path ' + S + ' d="M8.5 12h7"/><path ' + S + ' d="M14.2 9.5L17 12l-2.8 2.5"/>',
    pause: '<path ' + S + ' d="M9 6.2v11.6M15 6.2v11.6" stroke-width="2.5"/>',
    play: '<path ' + F + ' d="M8 5.2v13.6L19.2 12z"/>',
    pin: '<path ' + F + ' d="M12 21.2s6.2-5.5 6.2-10.4a6.2 6.2 0 10-12.4 0c0 4.9 6.2 10.4 6.2 10.4z"/><circle cx="12" cy="10.8" r="2.1" fill="#1a1a1a"/>',
    adjust: '<circle cx="12" cy="12" r="3.1" ' + S + '/><path ' + S + ' d="M12 3.5v3.2M12 17.3v3.2M3.5 12h3.2M17.3 12h3.2"/>',
    lock: '<rect x="6" y="10.5" width="12" height="9.2" rx="1.6" ' + S + '/><path ' + S + ' d="M8.2 10.5V8a3.8 3.8 0 017.6 0v2.5"/>',
    sun: '<circle cx="12" cy="12" r="3.6" ' + F + '/><path ' + S + ' d="M12 3.2v2M12 18.8v2M3.2 12h2M18.8 12h2M5.7 5.7l1.4 1.4M16.9 16.9l1.4 1.4M5.7 18.3l1.4-1.4M16.9 7.1l1.4-1.4"/>',
    rings: '<circle cx="12" cy="12" r="2.6" ' + F + '/><circle cx="12" cy="12" r="6.2" ' + S + '/><circle cx="12" cy="12" r="9.2" ' + S + ' opacity=".45"/>',
    ffwd: '<path ' + F + ' d="M4.5 6.2l7 5.8-7 5.8V6.2zm8 0l7 5.8-7 5.8V6.2z"/>',
    x: '<path ' + S + ' d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke-width="2"/>',
    lanes: '<path ' + S + ' d="M5 18.5V8.2a3 3 0 013-3h7.5"/><path ' + S + ' d="M12.5 3l3.2 3.2L12.5 9.4"/>'
  };

  function mount() {
    if (document.getElementById('ui-icons')) return;
    var symbols = Object.keys(ICONS).map(function (k) {
      return '<symbol id="i-' + k + '" viewBox="0 0 24 24">' + ICONS[k] + '</symbol>';
    }).join('');
    var wrap = document.createElement('div');
    wrap.innerHTML = '<svg id="ui-icons" xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">' + symbols + '</svg>';
    document.body.insertBefore(wrap.firstChild, document.body.firstChild);
  }

  window.uiIcon = function (name, cls) {
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  };

  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
