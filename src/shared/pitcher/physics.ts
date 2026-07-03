/**
 * Deterministic pitched-ball flight physics.
 *
 * This is intentionally NOT a general physics engine. Given the release
 * variables (velocity direction/magnitude, spin axis/rate, initial seam
 * orientation) and a set of physical coefficients, the whole flight —
 * gravity, air drag, Magnus lift, seam-wake side force, ground bounce — is
 * computed with pure fixed-timestep arithmetic. Same inputs always produce
 * the same trajectory, which is what lets the UI show an exact predicted
 * path and plate-crossing point.
 *
 * Coordinates: origin at the apex (back point) of home plate at ground
 * level; +y from the plate toward the pitching rubber, +x to the catcher's
 * right, z up. All units are SI (metres, seconds, radians). Rendering maps
 * this onto three.js space.
 *
 * Forces (uniform sphere, cross-section A = π·R²):
 *  - Gravity: (0, 0, −g).
 *  - Drag: −½·ρ·Cd·A·|v|·v / m — always opposite the velocity.
 *  - Magnus: (ρ·Cl·A·R / 2m)·(ω × v). Cl is the lift slope dC_L/dS of the
 *    linear small-spin-factor regime (C_L ≈ Cl·R·|ω⊥|/|v|), so backspin
 *    lifts, topspin drops, sidespin runs — all proportional to ρ.
 *  - Seam wake: ½·ρ·Cs·A·|v|²·(ŝ × v̂) / m, where ŝ is the ball-fixed seam
 *    axis (body ẑ) rotated by the current orientation quaternion. A pure
 *    deterministic function of state: with high spin the direction of ŝ × v̂
 *    whirls and averages out; with near-zero spin it changes slowly and the
 *    ball flutters (knuckleball); with exactly zero spin it is a constant
 *    side force. The initial orientation (seam angle) is a release input.
 *
 * Rotation state is quaternion-based exactly as in the sibling billiards
 * engine: ω stays a vector (a rotation *rate*), the orientation quaternion
 * is the accumulated rotation *state*, advanced by q ← Δq(ω·dt) ⊗ q. In
 * flight ω is constant (spin decay over 0.4 s is negligible); ground
 * bounces exchange spin through a capped tangential friction impulse.
 */

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Unit quaternion (x, y, z, w) representing a rotation. */
interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

function quatFromAxisAngle(axis: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) };
}

/** Rotates a vector by a unit quaternion: v' = q·v·q⁻¹. */
function rotateByQuat(q: Quat, v: Vec3): Vec3 {
  // t = 2·(q_vec × v); v' = v + w·t + q_vec × t.
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

export interface PitchState {
  /** Ball-centre position (m). */
  position: Vec3;
  /** Linear velocity (m/s). */
  velocity: Vec3;
  /** Angular velocity (rad/s), world frame. */
  spin: Vec3;
  /** Accumulated rotation from the reference pose, as a unit quaternion. */
  orientation: Quat;
}

export interface FieldConfig {
  /** Front edge of the pitching rubber (m from the plate apex). */
  rubberY: number;
  /** Plane where the strike zone is judged (front edge of the plate). */
  zoneY: number;
  /** Half the plate width (zone half-width, m). */
  zoneHalfWidth: number;
  /** Bottom of the strike zone (m). */
  zoneBottom: number;
  /** Top of the strike zone (m). */
  zoneTop: number;
  /** Plane behind the plate where the catcher ends the flight (m). */
  catchY: number;
}

export interface PhysicsParams {
  /** Ball radius (m). */
  ballRadius: number;
  /** Ball mass (kg). */
  ballMass: number;
  /** Gravitational acceleration (m/s²). */
  gravity: number;
  /** ρ — air density (kg/m³). Scales drag, Magnus and seam forces alike. */
  airDensity: number;
  /** Cd — drag coefficient. */
  dragCoefficient: number;
  /** Cl — Magnus lift slope (C_L per unit spin factor R·ω/|v|). */
  liftCoefficient: number;
  /** Cs — seam-wake side-force coefficient (knuckleball effect). */
  seamCoefficient: number;
  /** e — fraction of normal speed kept on a ground bounce. */
  groundRestitution: number;
  /** μg — ground tangential grip on a bounce, and rolling drag afterwards. */
  groundFriction: number;
  /** Speed below which a ball on the ground is snapped to rest (m/s). */
  stopSpeed: number;
}

export const DEFAULT_PARAMS: PhysicsParams = {
  ballRadius: 0.0366,
  ballMass: 0.145,
  gravity: 9.81,
  airDensity: 1.225,
  dragCoefficient: 0.35,
  liftCoefficient: 1.0,
  seamCoefficient: 0.2,
  groundRestitution: 0.4,
  groundFriction: 0.3,
  stopSpeed: 0.2,
};

/** Regulation geometry: 60'6" rubber, 17" plate, average strike zone. */
export const BASEBALL_FIELD: FieldConfig = {
  rubberY: 18.44,
  zoneY: 0.432,
  zoneHalfWidth: 0.216,
  zoneBottom: 0.53,
  zoneTop: 1.05,
  catchY: -1.1,
};

/** Fixed integration step (s). Deterministic results require a fixed step. */
export const SIM_DT = 1 / 600;

export interface ReleaseInput {
  /** Release speed (m/s). */
  speed: number;
  /** Horizontal aim (rad): 0 = straight at the plate, > 0 aims toward +x. */
  azimuthRad: number;
  /** Vertical aim (rad): > 0 aims upward. */
  elevationRad: number;
  /** Release point x (m): > 0 is the catcher's right. */
  releaseSide: number;
  /** Release point height z (m). */
  releaseHeight: number;
  /** Release distance in front of the rubber (m): y = rubberY − extension. */
  releaseExtension: number;
  /** Spin rate (rad/s). */
  spinRate: number;
  /**
   * Direction of the transverse spin axis (rad), seen from the catcher:
   * 0 = pure backspin (Magnus lifts), π/2 = Magnus pushes toward +x,
   * π = pure topspin (Magnus drops), 3π/2 = Magnus pushes toward −x.
   */
  spinDirectionRad: number;
  /**
   * Gyro tilt (rad): rotates the spin axis toward the flight direction.
   * 0 = fully transverse (maximum Magnus), ±π/2 = pure gyro (bullet spin,
   * no Magnus at all).
   */
  gyroRad: number;
  /**
   * Initial seam-axis orientation (rad), a rotation of the ball about the
   * flight direction. Only observable through the seam-wake force — it is
   * the knuckleball experiment variable.
   */
  seamAngleRad: number;
}

/** Builds the initial flight state from the release variables. */
export function createReleaseState(input: ReleaseInput, field: FieldConfig): PitchState {
  const cosEl = Math.cos(input.elevationRad);
  // Forward unit vector: at zero aim it is −ŷ (from the rubber to the plate).
  const f: Vec3 = {
    x: Math.sin(input.azimuthRad) * cosEl,
    y: -Math.cos(input.azimuthRad) * cosEl,
    z: Math.sin(input.elevationRad),
  };
  // Aim-frame spin basis: b̂ = f̂×ẑ is the pure-backspin axis (Magnus up),
  // û = b̂×f̂ is the axis whose Magnus pushes toward +x. Both are unit
  // vectors because f̂ is never vertical for a pitch.
  const bn = Math.hypot(f.x, f.y);
  const b: Vec3 = { x: f.y / bn, y: -f.x / bn, z: 0 };
  const u: Vec3 = {
    x: b.y * f.z - b.z * f.y,
    y: b.z * f.x - b.x * f.z,
    z: b.x * f.y - b.y * f.x,
  };
  const cosG = Math.cos(input.gyroRad);
  const axis: Vec3 = {
    x:
      cosG * (Math.cos(input.spinDirectionRad) * b.x + Math.sin(input.spinDirectionRad) * u.x) +
      Math.sin(input.gyroRad) * f.x,
    y:
      cosG * (Math.cos(input.spinDirectionRad) * b.y + Math.sin(input.spinDirectionRad) * u.y) +
      Math.sin(input.gyroRad) * f.y,
    z:
      cosG * (Math.cos(input.spinDirectionRad) * b.z + Math.sin(input.spinDirectionRad) * u.z) +
      Math.sin(input.gyroRad) * f.z,
  };
  return {
    position: {
      x: input.releaseSide,
      y: field.rubberY - input.releaseExtension,
      z: input.releaseHeight,
    },
    velocity: { x: input.speed * f.x, y: input.speed * f.y, z: input.speed * f.z },
    spin: { x: input.spinRate * axis.x, y: input.spinRate * axis.y, z: input.spinRate * axis.z },
    orientation: quatFromAxisAngle(f, input.seamAngleRad),
  };
}

export type PitchEvent =
  | {
      type: 'plate';
      /** Ball-centre crossing point on the zone plane (m). */
      x: number;
      z: number;
      /** Speed at the crossing (m/s). */
      speed: number;
      verdict: 'strike' | 'ball';
    }
  | { type: 'ground'; x: number; y: number; speed: number };

/** Strike if any part of the ball overlaps the zone rectangle. */
export function judgeZone(
  x: number,
  z: number,
  field: FieldConfig,
  params: PhysicsParams,
): 'strike' | 'ball' {
  const R = params.ballRadius;
  const inX = Math.abs(x) <= field.zoneHalfWidth + R;
  const inZ = z + R >= field.zoneBottom && z - R <= field.zoneTop;
  return inX && inZ ? 'strike' : 'ball';
}

export function clonePitch(state: PitchState): PitchState {
  return {
    position: { ...state.position },
    velocity: { ...state.velocity },
    spin: { ...state.spin },
    orientation: { ...state.orientation },
  };
}

/** True once the flight is over: caught behind the plate, or at rest. */
export function isFlightDone(
  state: PitchState,
  field: FieldConfig,
  params: PhysicsParams,
): boolean {
  if (state.position.y <= field.catchY) return true;
  const speed = Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z);
  return state.position.z <= params.ballRadius + 1e-6 && speed < params.stopSpeed;
}

/**
 * Advances the orientation quaternion by the world-frame angular velocity
 * over one step: q ← Δq ⊗ q with Δq = (ω̂·sin(|ω|·dt/2), cos(|ω|·dt/2)).
 * Renormalising each step keeps floating-point drift from denormalising q.
 */
function integrateOrientation(state: PitchState, dt: number): void {
  const w = state.spin;
  const mag = Math.hypot(w.x, w.y, w.z);
  if (mag < 1e-12) return;
  const half = (mag * dt) / 2;
  const s = Math.sin(half) / mag;
  const dx = w.x * s;
  const dy = w.y * s;
  const dz = w.z * s;
  const dw = Math.cos(half);
  const q = state.orientation;
  const { x, y, z, w: qw } = q;
  q.x = dw * x + dx * qw + dy * z - dz * y;
  q.y = dw * y - dx * z + dy * qw + dz * x;
  q.z = dw * z + dx * y - dy * x + dz * qw;
  q.w = dw * qw - dx * x - dy * y - dz * z;
  const n = Math.hypot(q.x, q.y, q.z, q.w);
  q.x /= n;
  q.y /= n;
  q.z /= n;
  q.w /= n;
}

/** Aerodynamic + gravity acceleration for the current state (in flight). */
function flightAcceleration(state: PitchState, params: PhysicsParams): Vec3 {
  const { ballRadius: R, ballMass: m, airDensity: rho } = params;
  const area = Math.PI * R * R;
  const v = state.velocity;
  const speed = Math.hypot(v.x, v.y, v.z);
  const a: Vec3 = { x: 0, y: 0, z: -params.gravity };
  if (speed < 1e-9) return a;

  // Drag: −½·ρ·Cd·A·|v|·v / m.
  const drag = (0.5 * rho * params.dragCoefficient * area * speed) / m;
  a.x -= drag * v.x;
  a.y -= drag * v.y;
  a.z -= drag * v.z;

  // Magnus: (ρ·Cl·A·R / 2m)·(ω × v).
  const w = state.spin;
  const magnus = (rho * params.liftCoefficient * area * R) / (2 * m);
  a.x += magnus * (w.y * v.z - w.z * v.y);
  a.y += magnus * (w.z * v.x - w.x * v.z);
  a.z += magnus * (w.x * v.y - w.y * v.x);

  // Seam wake: ½·ρ·Cs·A·|v|²·(ŝ × v̂) / m = ½·ρ·Cs·A·|v|·(ŝ × v) / m,
  // with ŝ the ball-fixed seam axis in world coordinates. Pure function of
  // the orientation state — see the header comment.
  if (params.seamCoefficient > 0) {
    const seam = rotateByQuat(state.orientation, { x: 0, y: 0, z: 1 });
    const cs = (0.5 * rho * params.seamCoefficient * area * speed) / m;
    a.x += cs * (seam.y * v.z - seam.z * v.y);
    a.y += cs * (seam.z * v.x - seam.x * v.z);
    a.z += cs * (seam.x * v.y - seam.y * v.x);
  }
  return a;
}

/**
 * Ground bounce: normal restitution + a capped tangential friction impulse
 * on the contact-point slip (which is how spin survives into the hop and
 * how the hop kills spin), mirroring the billiards cushion model.
 */
function bounceOffGround(state: PitchState, params: PhysicsParams): void {
  const { ballRadius: R, ballMass: m } = params;
  const v = state.velocity;
  const w = state.spin;

  const vn = v.z; // < 0 → moving into the ground
  const vnAfter = -params.groundRestitution * vn;
  const jn = m * (vnAfter - vn); // normal impulse magnitude (> 0)
  v.z = vnAfter;

  // Horizontal contact-point slip: u = v_t + ω × (−R·ẑ).
  const ux = v.x - R * w.y;
  const uy = v.y + R * w.x;
  const slip = Math.hypot(ux, uy);
  if (slip < 1e-9) return;
  // Impulse that would cancel the slip: Δslip = 3.5·Jt/m (velocity + spin).
  let jt = (m * slip) / 3.5;
  const jtMax = params.groundFriction * jn;
  if (jt > jtMax) jt = jtMax;
  const nux = ux / slip;
  const nuy = uy / slip;
  v.x -= (jt / m) * nux;
  v.y -= (jt / m) * nuy;
  const dw = (2.5 * jt) / (m * R);
  w.x -= dw * nuy;
  w.y += dw * nux;
}

/**
 * Advances the state by one fixed step of SIM_DT-scale `dt` (mutates
 * `state`). Pass an `events` array to collect this step's events.
 * Semi-implicit Euler: v ← v + a·dt, then p ← p + v·dt.
 */
export function stepPitch(
  state: PitchState,
  field: FieldConfig,
  params: PhysicsParams,
  dt: number,
  events?: PitchEvent[],
): void {
  const p = state.position;
  const v = state.velocity;
  const R = params.ballRadius;
  const onGround = p.z <= R + 1e-6 && Math.abs(v.z) < 1e-6;

  if (onGround) {
    // Rolling/skidding on grass: flat deceleration μg·g toward rest.
    const speed = Math.hypot(v.x, v.y);
    const dv = params.groundFriction * params.gravity * dt;
    if (speed <= Math.max(dv, params.stopSpeed)) {
      v.x = 0;
      v.y = 0;
      state.spin.x = 0;
      state.spin.y = 0;
      state.spin.z = 0;
    } else {
      const scale = (speed - dv) / speed;
      v.x *= scale;
      v.y *= scale;
      // Roll about the horizontal axis matching the travel (visual only).
      state.spin.x = -v.y / R;
      state.spin.y = v.x / R;
    }
    p.z = R;
  } else {
    const a = flightAcceleration(state, params);
    v.x += a.x * dt;
    v.y += a.y * dt;
    v.z += a.z * dt;
  }

  const prevX = p.x;
  const prevY = p.y;
  const prevZ = p.z;
  p.x += v.x * dt;
  p.y += v.y * dt;
  p.z += v.z * dt;
  integrateOrientation(state, dt);

  // Zone-plane crossing (front of the plate), interpolated inside the step.
  if (prevY > field.zoneY && p.y <= field.zoneY && v.y < 0) {
    const f = (prevY - field.zoneY) / (prevY - p.y);
    const cx = prevX + (p.x - prevX) * f;
    const cz = prevZ + (p.z - prevZ) * f;
    const speed = Math.hypot(v.x, v.y, v.z);
    events?.push({
      type: 'plate',
      x: cx,
      z: cz,
      speed,
      verdict: judgeZone(cx, cz, field, params),
    });
  }

  // Ground impact.
  if (p.z < R && v.z < 0) {
    p.z = R;
    const speed = Math.hypot(v.x, v.y, v.z);
    bounceOffGround(state, params);
    // A hop too small to resolve becomes rolling contact.
    if (state.velocity.z < 0.4) state.velocity.z = 0;
    events?.push({ type: 'ground', x: p.x, y: p.y, speed });
  }
}

interface TimedPitchEvent {
  /** Simulation clock at the event (s). */
  time: number;
  event: PitchEvent;
}

export interface PredictedFlight {
  /** Sampled ball-centre positions from release to the end of the flight. */
  points: Vec3[];
  events: TimedPitchEvent[];
  /** The plate crossing, if the pitch reached the zone plane. */
  plate: Extract<PitchEvent, { type: 'plate' }> | null;
}

/**
 * Runs the deterministic simulation to the end of the flight (or `maxTime`)
 * on a CLONE of the given state and returns the sampled trajectory plus all
 * events. Because the model is fully deterministic, this is exactly the
 * path the live simulation will follow for the same inputs.
 */
export function predictFlight(
  state: PitchState,
  field: FieldConfig,
  params: PhysicsParams,
  { maxTime = 12, sampleInterval = 1 / 120 }: { maxTime?: number; sampleInterval?: number } = {},
): PredictedFlight {
  const sim = clonePitch(state);
  const points: Vec3[] = [{ ...sim.position }];
  const events: TimedPitchEvent[] = [];
  const stepEvents: PitchEvent[] = [];
  const sampleSteps = Math.max(1, Math.round(sampleInterval / SIM_DT));
  const maxSteps = Math.ceil(maxTime / SIM_DT);
  let plate: PredictedFlight['plate'] = null;

  for (let step = 1; step <= maxSteps; step += 1) {
    stepEvents.length = 0;
    stepPitch(sim, field, params, SIM_DT, stepEvents);
    for (const event of stepEvents) {
      events.push({ time: step * SIM_DT, event });
      if (event.type === 'plate' && plate === null) plate = event;
    }
    if (step % sampleSteps === 0) points.push({ ...sim.position });
    if (isFlightDone(sim, field, params)) break;
  }
  points.push({ ...sim.position });
  return { points, events, plate };
}
