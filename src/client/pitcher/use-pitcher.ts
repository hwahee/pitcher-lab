/**
 * State container for the pitcher page.
 *
 * The physics state (the ball — carrying its orientation quaternion — and
 * the sim clock) lives in mutable refs so the render loop can advance it at
 * 600 Hz without going through React. React state holds only what the UI
 * renders: the control values, the phase, a low-frequency snapshot of the
 * ball, and the event log.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import {
  BASEBALL_FIELD,
  clonePitch,
  createReleaseState,
  DEFAULT_PARAMS,
  isFlightDone,
  SIM_DT,
  stepPitch,
  type PhysicsParams,
  type PitchEvent,
  type PitchState,
} from '@shared/pitcher/physics';

import { DEFAULT_RELEASE, toReleaseInput, type ReleaseSettings } from './config';

type SimPhase = 'idle' | 'running' | 'paused';

export interface SimLogEntry {
  /** Simulation clock at the moment of the event (s). */
  time: number;
  event: PitchEvent | { type: 'release' } | { type: 'end'; reason: 'caught' | 'stopped' };
}

const MAX_LOGGED_EVENTS = 24;

export interface PitcherSim {
  phase: SimPhase;
  release: ReleaseSettings;
  setRelease: (release: ReleaseSettings) => void;
  physics: PhysicsParams;
  setPhysics: (physics: PhysicsParams) => void;
  simSpeed: number;
  setSimSpeed: (speed: number) => void;
  /** Low-frequency copy of the ball state, for readouts. */
  snapshot: PitchState;
  simTime: number;
  log: SimLogEntry[];
  throwPitch: () => void;
  reset: () => void;
  togglePause: () => void;
  stepOnce: () => void;
  // Render-loop interface (stable refs; mutated without React re-renders).
  phaseRef: RefObject<SimPhase>;
  simSpeedRef: RefObject<number>;
  ballRef: RefObject<PitchState>;
  /** Advances the physics by `steps` fixed SIM_DT steps. */
  advance: (steps: number) => void;
}

function releasePose(release: ReleaseSettings): PitchState {
  const state = createReleaseState(toReleaseInput(release), BASEBALL_FIELD);
  state.velocity = { x: 0, y: 0, z: 0 };
  state.spin = { x: 0, y: 0, z: 0 };
  return state;
}

export function usePitcherSim(): PitcherSim {
  const [phase, setPhaseState] = useState<SimPhase>('idle');
  const [release, setRelease] = useState<ReleaseSettings>(DEFAULT_RELEASE);
  const [physics, setPhysicsState] = useState<PhysicsParams>(DEFAULT_PARAMS);
  const [simSpeed, setSimSpeedState] = useState(0.5);
  const [snapshot, setSnapshot] = useState<PitchState>(() => releasePose(DEFAULT_RELEASE));
  const [simTime, setSimTime] = useState(0);
  const [log, setLog] = useState<SimLogEntry[]>([]);

  const ballRef = useRef<PitchState>(releasePose(DEFAULT_RELEASE));
  const simTimeRef = useRef(0);
  const phaseRef = useRef<SimPhase>('idle');
  const physicsRef = useRef(physics);
  const simSpeedRef = useRef(simSpeed);
  /** True between a throw and the end of that flight. */
  const inFlightRef = useRef(false);

  const setPhase = useCallback((next: SimPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const setPhysics = useCallback((next: PhysicsParams) => {
    physicsRef.current = next;
    setPhysicsState(next);
  }, []);

  const setSimSpeed = useCallback((next: number) => {
    simSpeedRef.current = next;
    setSimSpeedState(next);
  }, []);

  const updateSnapshot = useCallback(() => {
    setSnapshot(clonePitch(ballRef.current));
    setSimTime(simTimeRef.current);
  }, []);

  const appendLog = useCallback((entries: SimLogEntry[]) => {
    if (entries.length > 0) setLog((prev) => [...prev, ...entries].slice(-MAX_LOGGED_EVENTS));
  }, []);

  const advance = useCallback(
    (steps: number) => {
      const ball = ballRef.current;
      const params = physicsRef.current;
      const events: PitchEvent[] = [];
      const logged: SimLogEntry[] = [];

      for (let i = 0; i < steps; i += 1) {
        events.length = 0;
        stepPitch(ball, BASEBALL_FIELD, params, SIM_DT, events);
        simTimeRef.current += SIM_DT;
        for (const event of events) logged.push({ time: simTimeRef.current, event });
        if (isFlightDone(ball, BASEBALL_FIELD, params)) {
          const reason = ball.position.y <= BASEBALL_FIELD.catchY ? 'caught' : 'stopped';
          logged.push({ time: simTimeRef.current, event: { type: 'end', reason } });
          inFlightRef.current = false;
          setPhase('idle');
          updateSnapshot();
          break;
        }
      }
      appendLog(logged);
    },
    [appendLog, setPhase, updateSnapshot],
  );

  const throwPitch = useCallback(() => {
    if (phaseRef.current !== 'idle') return;
    ballRef.current = createReleaseState(toReleaseInput(release), BASEBALL_FIELD);
    simTimeRef.current = 0;
    inFlightRef.current = true;
    setLog([{ time: 0, event: { type: 'release' } }]);
    setPhase('running');
    updateSnapshot();
  }, [release, setPhase, updateSnapshot]);

  const reset = useCallback(() => {
    ballRef.current = releasePose(release);
    simTimeRef.current = 0;
    inFlightRef.current = false;
    setLog([]);
    setPhase('idle');
    updateSnapshot();
  }, [release, setPhase, updateSnapshot]);

  const togglePause = useCallback(() => {
    if (phaseRef.current === 'running') {
      setPhase('paused');
      updateSnapshot();
    } else if (phaseRef.current === 'paused') {
      setPhase('running');
    }
  }, [setPhase, updateSnapshot]);

  const stepOnce = useCallback(() => {
    if (phaseRef.current !== 'paused') return;
    advance(Math.round(1 / 60 / SIM_DT));
    updateSnapshot();
  }, [advance, updateSnapshot]);

  // While idle before a throw, keep the visible ball at the release point
  // so release-variable changes are reflected immediately.
  useEffect(() => {
    if (phaseRef.current === 'idle' && !inFlightRef.current) {
      ballRef.current = releasePose(release);
      simTimeRef.current = 0;
      updateSnapshot();
    }
  }, [release, updateSnapshot]);

  // Refresh the readout at a low frequency while the simulation runs.
  useEffect(() => {
    if (phase !== 'running') return;
    const timer = setInterval(updateSnapshot, 100);
    return () => clearInterval(timer);
  }, [phase, updateSnapshot]);

  return {
    phase,
    release,
    setRelease,
    physics,
    setPhysics,
    simSpeed,
    setSimSpeed,
    snapshot,
    simTime,
    log,
    throwPitch,
    reset,
    togglePause,
    stepOnce,
    phaseRef,
    simSpeedRef,
    ballRef,
    advance,
  };
}
