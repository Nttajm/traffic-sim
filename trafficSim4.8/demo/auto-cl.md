---
name: "Auto-CL Demo Mock"
overview: "Standalone Auto-CL testbed with a real Frenet lattice planner, Tesla-FSD-style continuous meters (confidence, patience, blockage, comfort, assertiveness), and continuous dodge-or-yield behavior driven by how much of the ego corridor is occupied."
todos:
  - id: "scaffold-demo"
    content: "Create trafficSim4.8/demo/demo.html with 4-way scene, nominal left-turn reference, cone tools, and meter HUD"
    status: pending
  - id: "reference-frenet"
    content: "Arc-length reference path and Frenet projection (s, d) for the rear axle"
    status: pending
  - id: "occupancy-meters"
    content: "Corridor blockage, clearance, feasibility, confidence, patience, comfort, assertiveness meters from footprint samples"
    status: pending
  - id: "lattice"
    content: "Quintic Frenet lattice with footprint collision, curvature limits, drivable bounds, and scored cost"
    status: pending
  - id: "decision"
    content: "Meter-driven policy: nudge at speed, early lateral shift, slow-and-dodge, wait-then-commit, or hold"
    status: pending
  - id: "tracking"
    content: "Kinematic bicycle + pure pursuit; cruise scaled by confidence and blockage"
    status: pending
  - id: "verify"
    content: "Exercise bump, slight turn clip, heavy block, and sealed-path cases against the acceptance list"
    status: pending
isProject: false
---

# Auto-CL planner testbed (FSD-style meters)

## Goal

Self-contained page at [`trafficSim4.8/demo/demo.html`](trafficSim4.8/demo/demo.html). Real local planner (not a painted offset). Behavior is continuous and meter-driven, inspired by the Autopilot planning talk in [`transcript-fsd.txt`](trafficSim4.8/demo/transcript-fsd.txt): seed trajectories, score interactions on collision + comfort + progress, prefer smooth human-like choices, keep assertive options as high-cost fallbacks.

Vehicle numbers match [`ALLIE_CONFIG`](trafficSim4.8/engine.js): length 5.6 m, width 2.6 m, wheelbase 3.4 m, rear overhang 1.2 m. World units are meters.

## Scene

Fixed top-down canvas, dotted backdrop, no fly camera.

- 4-way asphalt cross (approaches 80 m × 14 m, 14×14 m box).
- One car, rear axle at 75% of the south approach, heading north into a left turn onto the west exit.
- Dashed reference CL (south lane → cubic left turn → west lane). Solid chosen trajectory overlaid.
- Cone tool: place / remove / clear. Cones are static occupancy disks (stand-in for stopped opposing left-turners or debris).

## Occupancy → meters

Every planner tick (10 Hz), sample the ego footprint along the **reference** CL for the next 40 m. For each sample, measure how much of the car’s width strip is occupied by cones.

| Meter | Meaning | 0 → 1 |
| --- | --- | --- |
| **Blockage** | Peak corridor occupancy fraction on the look-ahead | clear → fully sealed |
| **Clearance** | Min bumper-to-obstacle gap / 4 m, clamped | zero gap → ≥4 m |
| **Feasibility** | Fraction of lattice candidates that survive hard rejects | none → all |
| **Confidence** | Can we dodge without stopping? High when blockage is small, clearance healthy, and a gentle lateral offset already clears | stuck / sealed → easy nudge |
| **Patience** | How long we are willing to wait before asserting a detour | assert now → sit and wait |
| **Comfort** | Headroom vs jerk / accel / lateral rate of the best candidate | harsh → smooth |
| **Assertiveness** | Preference for progress over yielding (rises as patience drains) | yield → take the gap |
| **Progress** | Speed toward destination vs cruise, minus stall time | stalled → making good time |

**Coupling (the user-facing rules):**

- Small bump / partial clip of the width corridor → **high confidence, low patience**. Car nudges laterally early and barely slows (comfort stays high).
- Slight intersection conflict (cone clips the turn cubic given car width, but a small offset clears it) → **no stop, no full replan panic**. Shift the path a little beforehand (ANTICIPATE nudge). Slow only if blockage crosses a threshold.
- Heavy blockage (above ~0.55 corridor occupancy, or no small-offset candidate) → confidence drops, patience rises, cruise target falls; after patience expires, assert the best large detour (COMMIT).
- Sealed path → confidence ~0, assertiveness stays low, car holds.

Formulas (locked for implementation):

```
blockage   = max over samples of (occupied_width / ego_width)
confidence = clamp(1 - 1.4*blockage) * clamp(clearance) * clamp(0.35 + 0.65*feasibility)
patience   = clamp(0.15 + 0.85*blockage - 0.55*confidence)   // seconds budget = 0.4 + 2.0*patience
assertiveness = clamp(waitElapsed / patienceBudget)
comfort    = score of best candidate (jerk, lat rate); HUD shows 1 - normalizedCost
```

HUD: vertical stack of labeled bars on the left (Blockage, Clearance, Confidence, Patience, Assertiveness, Comfort, Feasibility, Progress). Patience bar drains while waiting. Status text names the active policy.

## Planner (interaction search lite)

From transcript: seed trajectories → branch on yield vs assert → score collision, comfort, progress; do not hard-delete aggressive options until nothing else works.

1. Build Frenet reference ρ(s) (0.5 m samples).
2. Lattice of quintic d(s) to terminals at horizons 15 / 25 / 40 m and offsets −6…+6 m, plus return-to-reference.
3. Hard rejects: ego OBB vs cones, κ ≤ tan(0.55)/wheelbase, stay on asphalt, |d| ≤ 0.3 m by exit endpoint.
4. Soft score: ∫d² + κ² + (dκ/ds)² + clearance shortfall + hysteresis vs last tick + (1 − humanLikeness), where humanLikeness prefers small |d| when confidence is high (gentle nudge looks human; huge swings only when blockage demands them).
5. Keep the best **gentle** candidate (terminal |d| ≤ 1.5 m) and the best **assert** candidate (any offset) even if soft cost is high — mirrors “don’t outright reject the jerk interaction if it is the only safe one.”

## Policy (replaces Instant/Delayed toggle)

Continuous; meters pick the branch each tick:

```mermaid
flowchart TD
  sense["Blockage Clearance Confidence"] --> mild{"blockage lt 0.25 and confidence gt 0.7"}
  mild -->|yes| nudge["NUDGE: small offset at near cruise"]
  mild -->|no| mid{"blockage lt 0.55 and gentle candidate exists"}
  mid -->|yes| shift["SHIFT: early lateral, light slowdown"]
  mid -->|no| wait{"patience remaining"}
  wait -->|yes| yield["YIELD: brake to clear stop, drain patience"]
  wait -->|no and assert ok| commit["COMMIT: large Auto-CL detour"]
  wait -->|no and sealed| hold["HOLD: stay stopped"]
```

Speed target:

- `vCruise = 8 m/s` on this page
- `vTarget = vCruise * (0.35 + 0.65*confidence) * (1 - 0.55*max(0, blockage - 0.25))`
- NUDGE keeps ≥ ~0.85 cruise. SHIFT scales with confidence. YIELD brakes to a stop at the last clear pose. COMMIT resumes from stop or crawl using the assert path.

When reference is clear for 0.4 s after a detour, blend back to d = 0.

## Tracking

Same as the live sim: rear-axle kinematic bicycle, pure pursuit (lookahead 4–13 m, gain 0.55), steer ≤ 0.55 rad. Never snap onto the polyline. Speed integrates toward `vTarget` with accel/decel scaled from ALLIE.

## UI

- Cone place / remove / clear
- Play / Pause / Reset
- Lattice overlay toggle (feasible faint, rejected fainter)
- Meter stack + policy label (`NUDGE` / `SHIFT` / `YIELD 0.8s` / `COMMIT` / `HOLD`)
- Optional scrub: preset scenes (bump in lane, slight turn clip, heavy opposing pack, sealed)

## Acceptance

- No cones: meters quiet (blockage ~0, confidence ~1), path hugs reference, full left turn exits on west CL.
- Small bump partially in width strip: Confidence high, Patience low, NUDGE without meaningful slowdown, no stop, never overlaps cone.
- Cone slightly clips left-turn cubic: SHIFT early, small offset before the box, mild slowdown only if blockage ≥ 0.25, still reaches exit CL.
- Heavy block in the box: Confidence drops, Patience fills, car slows / may YIELD ~1–2 s, then COMMIT a wider Auto-CL; footprint clear.
- Sealed: HOLD, Confidence ~0, Assertiveness does not force a collision.

## Out of scope

- No `engine.js` / live-sim wiring yet
- No moving agents, signals, ghost objects, or neural nets (meters are analytic stand-ins for those scores)
- No camera controls
