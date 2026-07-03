# Pitcher Lab (`/pitcher`)

A deterministic pitched-ball flight simulation rendered with
three.js / @react-three/fiber / @react-three/drei.

The goal is **not** a baseball game but a variable laboratory: you set the
release vector, the spin axis / rate, the initial seam orientation and the
physical coefficients, and the entire flight — drag deceleration, Magnus
break, seam-wake flutter, the plate crossing, ground bounces — is computed
deterministically and played back in 3D. Because the engine is a
fixed-timestep pure function, the predicted trajectory overlay is exactly
the path the live throw will follow.

## Where things live

| Piece                                             | Path                                 |
| ------------------------------------------------- | ------------------------------------ |
| Physics engine (pure TS, no rendering deps)       | `src/shared/pitcher/physics.ts`      |
| Engine tests (determinism, Magnus, seam, zone)    | `src/shared/pitcher/physics.test.ts` |
| Scenario (pitch presets, cameras, defaults)       | `src/client/pitcher/config.ts`       |
| Sim state container (refs + React state)          | `src/client/pitcher/use-pitcher.ts`  |
| 3D scene (field, zone, ball, prediction, cameras) | `src/client/pitcher/scene.tsx`       |
| Control panel                                     | `src/client/pitcher/controls.tsx`    |
| Page                                              | `src/client/pages/pitcher-page.tsx`  |

## Coordinates and field

Origin at the apex (back point) of home plate at ground level; +y from the
plate toward the pitching rubber, +x to the catcher's right, z up. SI units.
Regulation geometry (`BASEBALL_FIELD`): rubber at y = 18.44 m, strike zone
judged at the front edge of the plate (y = 0.432 m), zone half-width
0.216 m, bottom 0.53 m, top 1.05 m, catcher plane at y = −1.1 m.

Fixed step `SIM_DT = 1/600 s` — determinism requires that the step never
varies, so the render loop feeds an accumulator, never `dt`.

## Release variables (`ReleaseInput` / `createReleaseState`)

- **speed** (m/s) with **azimuth** / **elevation** aim angles → the initial
  velocity vector (0° azimuth points straight at the plate).
- **releaseSide / releaseHeight / releaseExtension** → the release point
  `(side, rubberY − extension, height)`.
- **spinRate** (rad/s; the UI edits rpm) on an axis built from two angles in
  the aim frame: **spinDirection** (0 = pure backspin → Magnus up, 90° →
  Magnus toward +x, 180° = topspin) and **gyro** (tilts the axis toward the
  flight direction; ±90° = bullet spin, no Magnus).
- **seamAngle** — the initial orientation of the ball (a rotation about the
  flight axis). Only observable through the seam-wake force; it is the
  knuckleball experiment variable.

Pitch presets in the UI are pure sugar: they overwrite these variables with
stored values (`config.ts`), pre-solved so each preset crosses the zone
under `DEFAULT_PARAMS`. The engine never sees a pitch type.

## Physics model

Uniform sphere, cross-section `A = π·R²`. Four forces in flight:

- **Gravity** `(0, 0, −g)`.
- **Drag** `−½·ρ·Cd·A·|v|·v / m`.
- **Magnus** `(ρ·Cl·A·R / 2m)·(ω × v)`. `Cl` is the lift slope per spin
  factor (C_L ≈ Cl·R·|ω⊥|/|v|, the linear small-spin-factor regime), so a
  2250 rpm four-seam gains ≈ 6–7 m/s² of lift at default coefficients.
  Pure gyro spin gives no Magnus initially; gravity bending the velocity
  away from the fixed spin axis revives a small late break (tested).
- **Seam wake** `½·ρ·Cs·A·|v|²·(ŝ × v̂) / m`, with ŝ the ball-fixed seam
  axis (body ẑ) rotated by the current orientation quaternion — a pure
  deterministic function of state. Behaviour that falls out of it:
  - High spin, seam axis ⊥ spin axis: the force direction whirls at the
    spin rate and cancels (tested to < 1 cm at the plate).
  - The invariant component ŝ·ω̂ never whirls away, so a tilted seam axis
    adds persistent movement even at fastball spin — an emergent analogue
    of the real seam-shifted-wake effect (tested).
  - Near-zero spin: the force direction changes slowly → knuckleball
    flutter; the initial seam angle visibly changes the flight (tested).
  - Exactly zero spin: a constant side force — smooth curve, still
    deterministic.

All three aerodynamic forces scale with the air density ρ, which is a
first-class slider: ρ = 0 is a vacuum (analytic parabola, tested), 1.0 is
roughly Denver, 1.225 sea level.

Rotation state is quaternion-based exactly as in the sibling billiards lab:
ω stays a vector (an instantaneous rotation _rate_), the orientation
quaternion is the accumulated rotation _state_, advanced each step by
`q ← Δq(ω·dt) ⊗ q` and renormalised. In flight ω is constant (spin decay
over a 0.4 s pitch is negligible). Rendering maps physics space onto
three.js space with the proper rotation `(x, y, z) → [x, z, −y]` (and the
same for quaternions).

Integration is semi-implicit Euler (`v ← v + a·dt`, then `p ← p + v·dt`).

## Events and termination

- **Plate crossing**: when the ball crosses the zone plane moving toward
  the catcher, the crossing point is interpolated inside the step and
  judged — a strike if any part of the ball overlaps the zone rectangle
  (`judgeZone`). Emitted as a `plate` event with position/speed/verdict.
- **Ground bounce**: normal restitution `e` plus a tangential friction
  impulse (capped at `μg·|Jn|`) on the contact-point slip, exchanging spin
  — mirroring the billiards cushion model. Hops too small to resolve
  become rolling contact, which decelerates at `μg·g` until rest.
- **Flight end** (`isFlightDone`): behind the catcher plane, or at rest on
  the ground.

`predictFlight()` runs the same engine on a clone of the release state to
the end of the flight and returns the sampled trajectory plus all events —
because the model is fully deterministic this is exactly what the live run
will do. The page also runs a second prediction with `Cl = Cs = 0` to
report the "break" (plate-crossing shift versus the spin-free flight).

## UI variables

- **Presets**: four-seam, two-seam, cutter, slider, curveball, changeup,
  splitter, knuckleball — value writers only.
- **Release**: speed (km/h in the UI; the engine works in m/s), azimuth
  (°), elevation (°), side (m), height (m), extension (m).
- **Spin**: rate (rpm), direction (°), gyro (°), seam angle (°).
- **Physics coefficients**: air density ρ, drag Cd, Magnus Cl, seam Cs,
  gravity g, ground restitution & friction — all adjustable live; the
  prediction reruns on every change.
- **Simulation**: playback speed (0.05–2×; a pitch lasts ~0.4 s so slow
  motion is the default), pause / resume, single-step (1/60 s), reset,
  prediction overlay toggle.
- **Viewpoints**: right-handed batter (default), catcher, umpire, pitcher,
  side, overhead — each preset is only a starting pose for the orbit
  controls, so the camera can fly anywhere from any of them.
- **Scene**: a regulation-marked field (bases and base paths, infield
  grass/dirt, foul lines and poles, the 1B runner's lane, batter's and
  catcher's boxes, mow stripes, warning track, outfield wall) plus a rough
  pitching-machine model at the release point. The machine is a
  self-contained .gltf generated by `scripts/build-pitching-machine.ts`
  (committed at `src/client/pitcher/assets/pitching-machine.gltf`, inlined
  through a generated TS twin so no asset loader is needed) and follows the
  release position and aim angles. A throw button floats on the canvas.
- **Live state**: ball speed and spin, sim clock, plate readout (verdict,
  crossing point, speed, flight time, break) and an event log (release /
  plate / bounce / caught / stopped).
