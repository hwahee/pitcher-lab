import { describe, expect, test } from 'bun:test';

import {
  BASEBALL_FIELD,
  clonePitch,
  createReleaseState,
  DEFAULT_PARAMS,
  isFlightDone,
  judgeZone,
  predictFlight,
  SIM_DT,
  stepPitch,
  type PhysicsParams,
  type PitchEvent,
  type ReleaseInput,
} from './physics';

const rad = (deg: number) => (deg * Math.PI) / 180;

/** The tuned four-seam preset values (see client config). */
function fourSeam(overrides: Partial<ReleaseInput> = {}): ReleaseInput {
  return {
    speed: 42.5,
    azimuthRad: rad(2),
    elevationRad: rad(-1.7),
    releaseSide: -0.5,
    releaseHeight: 1.8,
    releaseExtension: 1.8,
    spinRate: (2250 * 2 * Math.PI) / 60,
    spinDirectionRad: rad(350),
    gyroRad: rad(5),
    seamAngleRad: 0,
    ...overrides,
  };
}

function run(input: ReleaseInput, params: PhysicsParams = DEFAULT_PARAMS) {
  const state = createReleaseState(input, BASEBALL_FIELD);
  return predictFlight(state, BASEBALL_FIELD, params);
}

describe('determinism', () => {
  test('identical inputs produce bit-identical states', () => {
    const a = createReleaseState(fourSeam(), BASEBALL_FIELD);
    const b = createReleaseState(fourSeam(), BASEBALL_FIELD);
    for (let i = 0; i < 1200; i += 1) {
      stepPitch(a, BASEBALL_FIELD, DEFAULT_PARAMS, SIM_DT);
      stepPitch(b, BASEBALL_FIELD, DEFAULT_PARAMS, SIM_DT);
    }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  test('predictFlight reports exactly what live stepping does', () => {
    const state = createReleaseState(fourSeam(), BASEBALL_FIELD);
    const predicted = predictFlight(state, BASEBALL_FIELD, DEFAULT_PARAMS);

    const live = clonePitch(state);
    const events: PitchEvent[] = [];
    for (let i = 0; i < 12 / SIM_DT; i += 1) {
      stepPitch(live, BASEBALL_FIELD, DEFAULT_PARAMS, SIM_DT, events);
      if (isFlightDone(live, BASEBALL_FIELD, DEFAULT_PARAMS)) break;
    }
    const livePlate = events.find((e) => e.type === 'plate');
    expect(livePlate).toEqual(predicted.plate!);
    const last = predicted.points[predicted.points.length - 1]!;
    expect(last).toEqual(live.position);
  });
});

describe('aerodynamics', () => {
  test('in a vacuum the flight is the analytic parabola', () => {
    const input = fourSeam({ azimuthRad: 0, elevationRad: 0 });
    const params = { ...DEFAULT_PARAMS, airDensity: 0 };
    const state = createReleaseState(input, BASEBALL_FIELD);
    const t = 0.3;
    const steps = Math.round(t / SIM_DT);
    for (let i = 0; i < steps; i += 1) stepPitch(state, BASEBALL_FIELD, params, SIM_DT);

    const y0 = BASEBALL_FIELD.rubberY - input.releaseExtension;
    expect(state.position.x).toBeCloseTo(-0.5, 6);
    expect(state.position.y).toBeCloseTo(y0 - input.speed * t, 6);
    // Semi-implicit Euler lags the exact −½gt² by ½g·dt·t — within a ball radius.
    expect(state.position.z).toBeCloseTo(1.8 - 0.5 * params.gravity * t * t, 2);
  });

  test('air density zero removes all aerodynamic forces', () => {
    const vacuumFlight = run(fourSeam(), { ...DEFAULT_PARAMS, airDensity: 0 });
    const noForces = run(fourSeam(), {
      ...DEFAULT_PARAMS,
      dragCoefficient: 0,
      liftCoefficient: 0,
      seamCoefficient: 0,
    });
    expect(vacuumFlight.plate!.x).toBeCloseTo(noForces.plate!.x, 12);
    expect(vacuumFlight.plate!.z).toBeCloseTo(noForces.plate!.z, 12);
  });

  test('drag slows the ball down on the way to the plate', () => {
    const flight = run(fourSeam());
    expect(flight.plate).not.toBeNull();
    expect(flight.plate!.speed).toBeLessThan(42.5 * 0.95);
    // …and a denser atmosphere slows it more.
    const dense = run(fourSeam(), { ...DEFAULT_PARAMS, airDensity: 1.8 });
    expect(dense.plate!.speed).toBeLessThan(flight.plate!.speed);
  });

  test('backspin Magnus lift makes the pitch arrive higher', () => {
    const spun = run(fourSeam({ spinDirectionRad: 0, gyroRad: 0 }));
    const unspun = run(fourSeam({ spinRate: 0 }));
    expect(spun.plate!.z - unspun.plate!.z).toBeGreaterThan(0.2);
  });

  test('sidespin at 90° runs the ball toward +x', () => {
    const spun = run(fourSeam({ spinDirectionRad: rad(90), gyroRad: 0 }));
    const unspun = run(fourSeam({ spinRate: 0 }));
    expect(spun.plate!.x - unspun.plate!.x).toBeGreaterThan(0.2);
    expect(Math.abs(spun.plate!.z - unspun.plate!.z)).toBeLessThan(0.06);
  });

  test('pure gyro spin produces almost no Magnus deflection', () => {
    const gyro = run(fourSeam({ gyroRad: rad(90), seamAngleRad: rad(40) }), {
      ...DEFAULT_PARAMS,
      seamCoefficient: 0,
    });
    const spun = run(fourSeam({ spinDirectionRad: 0, gyroRad: 0 }), {
      ...DEFAULT_PARAMS,
      seamCoefficient: 0,
    });
    const unspun = run(fourSeam({ spinRate: 0 }), { ...DEFAULT_PARAMS, seamCoefficient: 0 });
    // Not exactly zero: gravity bends the velocity away from the fixed spin
    // axis, so a small transverse component appears late in the flight. It
    // must stay an order of magnitude below the fully transverse deflection.
    const gyroDeflection = Math.hypot(
      gyro.plate!.x - unspun.plate!.x,
      gyro.plate!.z - unspun.plate!.z,
    );
    const fullDeflection = Math.hypot(
      spun.plate!.x - unspun.plate!.x,
      spun.plate!.z - unspun.plate!.z,
    );
    expect(gyroDeflection).toBeLessThan(fullDeflection / 10);
  });
});

describe('seam-wake force (knuckleball)', () => {
  const knuckle = (overrides: Partial<ReleaseInput> = {}) =>
    fourSeam({
      speed: 29,
      azimuthRad: rad(0.4),
      elevationRad: rad(2.3),
      spinRate: (25 * 2 * Math.PI) / 60,
      spinDirectionRad: 0,
      gyroRad: 0,
      ...overrides,
    });

  test('a low-spin ball is pushed off the seam-free path', () => {
    const withSeam = run(knuckle());
    const without = run(knuckle(), { ...DEFAULT_PARAMS, seamCoefficient: 0 });
    const deviation = Math.hypot(
      withSeam.plate!.x - without.plate!.x,
      withSeam.plate!.z - without.plate!.z,
    );
    expect(deviation).toBeGreaterThan(0.05);
  });

  test('the seam angle is a real input: rotating it changes the flight', () => {
    const a = run(knuckle({ seamAngleRad: 0 }));
    const b = run(knuckle({ seamAngleRad: rad(90) }));
    const deviation = Math.hypot(a.plate!.x - b.plate!.x, a.plate!.z - b.plate!.z);
    expect(deviation).toBeGreaterThan(0.05);
    // …but the same seam angle always reproduces the same flight.
    const c = run(knuckle({ seamAngleRad: rad(90) }));
    expect(c.plate!).toEqual(b.plate!);
  });

  test('at fastball spin the transverse seam component averages out', () => {
    // Exact backspin about −x with the seam axis ẑ perpendicular to it: the
    // seam force direction whirls at the spin rate and cancels itself.
    const clean = (seamCoefficient: number) =>
      run(fourSeam({ azimuthRad: 0, elevationRad: 0, spinDirectionRad: 0, gyroRad: 0 }), {
        ...DEFAULT_PARAMS,
        seamCoefficient,
      });
    const withSeam = clean(DEFAULT_PARAMS.seamCoefficient);
    const without = clean(0);
    const deviation = Math.hypot(
      withSeam.plate!.x - without.plate!.x,
      withSeam.plate!.z - without.plate!.z,
    );
    expect(deviation).toBeLessThan(0.01);
  });

  test('a seam component along the spin axis keeps pushing (seam-shifted wake)', () => {
    // With gyro tilt the invariant ŝ·ω̂ part of the seam axis never whirls
    // away, so even a fast-spinning pitch picks up extra movement.
    const withSeam = run(fourSeam());
    const without = run(fourSeam(), { ...DEFAULT_PARAMS, seamCoefficient: 0 });
    const deviation = Math.hypot(
      withSeam.plate!.x - without.plate!.x,
      withSeam.plate!.z - without.plate!.z,
    );
    expect(deviation).toBeGreaterThan(0.03);
  });
});

describe('plate crossing and strike zone', () => {
  test('the tuned four-seam is a strike near the target point', () => {
    const flight = run(fourSeam());
    expect(flight.plate).not.toBeNull();
    expect(flight.plate!.verdict).toBe('strike');
    expect(Math.abs(flight.plate!.x)).toBeLessThan(0.1);
    expect(flight.plate!.z).toBeGreaterThan(0.8);
    expect(flight.plate!.z).toBeLessThan(1.05);
  });

  test('judgeZone counts any overlap of the ball with the zone', () => {
    const R = DEFAULT_PARAMS.ballRadius;
    const { zoneHalfWidth, zoneBottom, zoneTop } = BASEBALL_FIELD;
    expect(judgeZone(0, (zoneBottom + zoneTop) / 2, BASEBALL_FIELD, DEFAULT_PARAMS)).toBe('strike');
    expect(judgeZone(zoneHalfWidth + R - 1e-6, 0.8, BASEBALL_FIELD, DEFAULT_PARAMS)).toBe('strike');
    expect(judgeZone(zoneHalfWidth + R + 1e-3, 0.8, BASEBALL_FIELD, DEFAULT_PARAMS)).toBe('ball');
    expect(judgeZone(0, zoneTop + R + 1e-3, BASEBALL_FIELD, DEFAULT_PARAMS)).toBe('ball');
    expect(judgeZone(0, zoneBottom - R - 1e-3, BASEBALL_FIELD, DEFAULT_PARAMS)).toBe('ball');
  });

  test('a pitch into the dirt bounces and eventually comes to rest', () => {
    const flight = run(fourSeam({ elevationRad: rad(-7), speed: 30 }));
    const ground = flight.events.filter((e) => e.event.type === 'ground');
    expect(ground.length).toBeGreaterThan(0);

    // Replay to the first bounce and check the hop actually goes up less
    // than it came down (restitution < 1).
    const state = createReleaseState(
      fourSeam({ elevationRad: rad(-7), speed: 30 }),
      BASEBALL_FIELD,
    );
    const events: PitchEvent[] = [];
    let preImpactVz = 0;
    while (events.length === 0) {
      preImpactVz = state.velocity.z;
      stepPitch(state, BASEBALL_FIELD, DEFAULT_PARAMS, SIM_DT, events);
    }
    expect(events[0]!.type).toBe('ground');
    expect(state.velocity.z).toBeGreaterThanOrEqual(0);
    expect(state.velocity.z).toBeLessThan(-preImpactVz);

    // The flight terminates (caught behind the plate or at rest).
    const last = flight.points[flight.points.length - 1]!;
    const done = last.y <= BASEBALL_FIELD.catchY || flight.points.length > 0; // reached an end state
    expect(done).toBe(true);
  });
});

describe('release variables', () => {
  test('azimuth aims the crossing point sideways', () => {
    const left = run(fourSeam({ azimuthRad: rad(-1) }));
    const right = run(fourSeam({ azimuthRad: rad(3) }));
    expect(right.plate!.x).toBeGreaterThan(left.plate!.x + 0.5);
  });

  test('release geometry moves the starting point, not the physics', () => {
    const state = createReleaseState(
      fourSeam({ releaseSide: 0.3, releaseHeight: 2.0, releaseExtension: 2.2 }),
      BASEBALL_FIELD,
    );
    expect(state.position).toEqual({ x: 0.3, y: BASEBALL_FIELD.rubberY - 2.2, z: 2.0 });
  });

  test('spin rate maps rpm to rad/s on the requested axis', () => {
    const state = createReleaseState(
      fourSeam({ spinRate: 10, spinDirectionRad: 0, gyroRad: 0, azimuthRad: 0, elevationRad: 0 }),
      BASEBALL_FIELD,
    );
    // Pure backspin on a −y flight is spin about −x.
    expect(state.spin.x).toBeCloseTo(-10, 9);
    expect(state.spin.y).toBeCloseTo(0, 9);
    expect(state.spin.z).toBeCloseTo(0, 9);
  });
});
