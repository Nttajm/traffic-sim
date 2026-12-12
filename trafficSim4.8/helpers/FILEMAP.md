# trafficSim 4.8 — File map (read this first)

Short “where is X?” index for humans and agents. Prefer opening the named file over `index4_8.html` unless you need DOM chrome.

Deep behavior notes: [`CODEBASE.md`](./CODEBASE.md). Changelog: [`updates.md`](./updates.md).

## Load order

1. Leaflet (CDN)
2. Inline world script in `index4_8.html` (geometry, build, paint, junctions, merge, ref overlay) — **shrinking over time**
3. `icons.js` → `signals.js` → `engine.js`
4. `js/maps/map-store.js` **before** units/items (they monkey-patch save/load)
5. `lanes.js` → `units.js` → `items.js` → `paths.js` → `ui-bridge.js`
6. `js/maps/traffic-state-ui.js` → `js/boot.js`

No bundler. Classic scripts share window / global lexical bindings.

## Keyword → file

| Looking for… | Open |
|--------------|------|
| HTML chrome (toolbar, strip, menus) | `index4_8.html` (markup only past ~line 747) |
| Analog UI wiring / tips / menus | `ui-bridge.js` |
| Board / overlay CSS | `ui.css`, `sim-shell.css` |
| SVG icon sprite | `icons.js` |
| **Save / load map**, serialize segments, blank/export/import | `js/maps/map-store.js` |
| **Traffic state** panel, load screen, Apply parking | `js/maps/traffic-state-ui.js` |
| Boot / auto-load last map / resize | `js/boot.js` |
| Signal heads, phases, `movementDisplay` | `signals.js` |
| ALLIE graph, cars, tick, constraints, parking motion | `engine.js` (still large — split later) |
| MUTCD road skins / realistic paint | `lanes.js` |
| Zoning polygons | `units.js` |
| Curb parking bays authoring | `items.js` |
| Path / lane-graph edit helpers | `paths.js` |
| Build geometry, junctions, merge, canvas paint, ref tiles | **still** inline in `index4_8.html` `<script>` |
| Sign PNGs | `signs/` |

## Inline script sections (until extracted)

Inside `index4_8.html` large `<script>`, search these banners:

| Banner | Topic |
|--------|--------|
| `CANVAS 2D RENDERER` | canvas, `segments`/`nodes`, constants |
| (early fns) | lane graph visibility, junction editor, approach controls |
| world cache / `renderFrame` | static world cache, LOD, segment/junction draw |
| `JUNCTION MARKER` / drag / inset | junction reposition, stub inset |
| `LANE-GRAPH ENGINE` | `calculateCurves`, turns, edges |
| `VIEWPORT` | pan / zoom |
| `CLICK HANDLING` | build / place roads |
| `MERGE RAMPS` | merge ramp authoring |
| `MAP REFERENCE OVERLAY` | Leaflet trace overlay |

## Engine banners (until split)

In `engine.js`, search:

| Banner | Topic |
|--------|--------|
| `ALLIE ENGINE` | atoms, Dijkstra, rebuild |
| `CAR SIMULATION` | bicycle model, spawn, follow |
| `PLAYER CONTROL` | take over car |
| `LANE CHANGES` | windows, overtake |
| constraints / signed junction | stop / yield / ROW / signals |
| `PARALLEL PARKING` | reverse RH maneuver |
| spawners / `Main loop` | `tick` / `stepSim` |

## Agent tips

- Do **not** read all of `index4_8.html` or `engine.js` for a one-function change — grep the banner or use this table.
- Each extracted file starts with `// Owns:` / `// Expects:` / `// Exposes:` headers.
- After moving more sections out of the HTML, update this file and the load-order list in `CODEBASE.md`.
