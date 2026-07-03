/**
 * three.js scene for the pitcher page (react-three-fiber + drei).
 *
 * Physics coordinates are field x/y with z up (origin at the plate apex,
 * +y toward the rubber); three.js space is y-up, so a point maps as
 * (x, y, z) → [x, z, −y] — a proper rotation, so the orientation quaternion
 * maps the same way: (x, y, z, w) → (x, z, −y, w).
 *
 * The frame loop (inside <BallMesh/>) advances the deterministic engine
 * with a fixed-step accumulator; rendering only mirrors the mutable state.
 */
import { Line, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Shape, type Mesh, type Vector3 } from 'three';

import {
  BASEBALL_FIELD,
  DEFAULT_PARAMS,
  SIM_DT,
  type PredictedFlight,
} from '@shared/pitcher/physics';

import { cameraPreset, type CameraPresetId } from './config';
import { makeBaseballTexture } from './textures';
import type { PitcherSim } from './use-pitcher';

const BALL_RADIUS = DEFAULT_PARAMS.ballRadius;
const FIELD = BASEBALL_FIELD;

/** Field (x, y, z-up) → three.js [x, z, −y]. */
function toScene(x: number, y: number, z: number): [number, number, number] {
  return [x, z, -y];
}

const GRASS_COLOR = '#2e6b3c';
const DIRT_COLOR = '#a5773f';
const LINE_COLOR = '#e8e4d8';

function Field() {
  const plateShape = useMemo(() => {
    // Home plate pentagon in the ground plane (drawn in x/−y ≡ scene x/z).
    const s = new Shape();
    const half = 0.216;
    s.moveTo(0, 0); // apex at the origin
    s.lineTo(-half, -half);
    s.lineTo(-half, -FIELD.zoneY);
    s.lineTo(half, -FIELD.zoneY);
    s.lineTo(half, -half);
    s.closePath();
    return s;
  }, []);

  const batterBox = (side: 1 | -1) => {
    const x0 = side * 0.37;
    const x1 = side * 1.59;
    const y0 = -0.69;
    const y1 = 1.14;
    return [
      toScene(x0, y0, 0.004),
      toScene(x1, y0, 0.004),
      toScene(x1, y1, 0.004),
      toScene(x0, y1, 0.004),
      toScene(x0, y0, 0.004),
    ] as const;
  };

  return (
    <group>
      {/* Grass. */}
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -FIELD.rubberY / 2]}>
        <planeGeometry args={[70, 70]} />
        <meshStandardMaterial color={GRASS_COLOR} roughness={1} />
      </mesh>
      {/* Dirt circles around the plate and the mound. */}
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, -0.2]}>
        <circleGeometry args={[3.9, 48]} />
        <meshStandardMaterial color={DIRT_COLOR} roughness={1} />
      </mesh>
      <mesh
        receiveShadow
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.002, -FIELD.rubberY + 0.2]}
      >
        <circleGeometry args={[2.9, 48]} />
        <meshStandardMaterial color={DIRT_COLOR} roughness={1} />
      </mesh>
      {/* Mound (visual only — the physics ground is the z = 0 plane). */}
      <mesh castShadow receiveShadow position={[0, 0.02, -FIELD.rubberY + 0.2]}>
        <coneGeometry args={[2.7, 0.5, 40]} />
        <meshStandardMaterial color={DIRT_COLOR} roughness={1} />
      </mesh>
      {/* Pitching rubber on top of the mound. */}
      <mesh castShadow position={[0, 0.27, -FIELD.rubberY - 0.08]}>
        <boxGeometry args={[0.61, 0.03, 0.15]} />
        <meshStandardMaterial color={LINE_COLOR} roughness={0.8} />
      </mesh>
      {/* Home plate. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <shapeGeometry args={[plateShape]} />
        <meshStandardMaterial color={LINE_COLOR} roughness={0.7} />
      </mesh>
      {/* Batter's boxes. */}
      <Line points={batterBox(1)} color={LINE_COLOR} lineWidth={1.5} transparent opacity={0.8} />
      <Line points={batterBox(-1)} color={LINE_COLOR} lineWidth={1.5} transparent opacity={0.8} />
    </group>
  );
}

function StrikeZone() {
  const { zoneHalfWidth: w, zoneBottom: b, zoneTop: t, zoneY: y } = FIELD;
  const frame = [
    toScene(-w, y, b),
    toScene(w, y, b),
    toScene(w, y, t),
    toScene(-w, y, t),
    toScene(-w, y, b),
  ] as const;
  return (
    <group>
      <Line points={frame} color="#6db6ff" lineWidth={2} transparent opacity={0.9} />
      <mesh position={toScene(0, y, (b + t) / 2)}>
        <planeGeometry args={[2 * w, t - b]} />
        <meshStandardMaterial color="#6db6ff" transparent opacity={0.08} depthWrite={false} />
      </mesh>
    </group>
  );
}

function BallMesh({ sim }: { sim: PitcherSim }) {
  const meshRef = useRef<Mesh>(null);
  const accumulatorRef = useRef(0);

  const texture = useMemo(() => makeBaseballTexture(), []);
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame((_, delta) => {
    if (sim.phaseRef.current === 'running') {
      // Fixed-step accumulator: rendering rate never affects the trajectory.
      accumulatorRef.current += Math.min(delta, 0.25) * sim.simSpeedRef.current;
      const steps = Math.floor(accumulatorRef.current / SIM_DT);
      if (steps > 0) {
        accumulatorRef.current -= steps * SIM_DT;
        sim.advance(steps);
      }
    }
    const mesh = meshRef.current;
    const ball = sim.ballRef.current;
    if (!mesh) return;
    const p = ball.position;
    mesh.position.set(p.x, p.z, -p.y);
    const q = ball.orientation;
    mesh.quaternion.set(q.x, q.z, -q.y, q.w);
  });

  return (
    <mesh ref={meshRef} castShadow>
      <sphereGeometry args={[BALL_RADIUS, 48, 32]} />
      <meshStandardMaterial map={texture} roughness={0.45} metalness={0} />
    </mesh>
  );
}

function PredictionLine({ flight }: { flight: PredictedFlight }) {
  if (flight.points.length < 2) return null;
  const plate = flight.plate;
  return (
    <group>
      <Line
        points={flight.points.map((p) => toScene(p.x, p.y, p.z))}
        color="#ffd166"
        lineWidth={2}
        transparent
        opacity={0.75}
      />
      {plate && (
        <mesh position={toScene(plate.x, FIELD.zoneY, plate.z)}>
          <sphereGeometry args={[BALL_RADIUS, 20, 14]} />
          <meshStandardMaterial
            color={plate.verdict === 'strike' ? '#4ade80' : '#f87171'}
            transparent
            opacity={0.55}
          />
        </mesh>
      )}
    </group>
  );
}

/** Re-poses the camera whenever the viewpoint preset changes. */
function CameraRig({ presetId }: { presetId: CameraPresetId }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as {
    target: Vector3;
    update: () => void;
  } | null;

  useEffect(() => {
    const preset = cameraPreset(presetId);
    camera.position.set(...toScene(...(preset.position as [number, number, number])));
    if (controls) {
      controls.target.set(...toScene(...(preset.target as [number, number, number])));
      controls.update();
    } else {
      camera.lookAt(...toScene(...(preset.target as [number, number, number])));
    }
  }, [presetId, camera, controls]);

  return null;
}

export function PitcherScene({
  sim,
  prediction,
  cameraId,
}: {
  sim: PitcherSim;
  prediction: PredictedFlight | null;
  cameraId: CameraPresetId;
}) {
  return (
    <Canvas shadows dpr={[1, 2]} camera={{ fov: 50, near: 0.05, far: 200 }}>
      <color attach="background" args={['#141c2a']} />
      <fog attach="fog" args={['#141c2a', 45, 90]} />
      <ambientLight intensity={0.55} />
      <directionalLight
        position={[10, 18, -4]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-camera-far={60}
      />
      <Field />
      <StrikeZone />
      <BallMesh sim={sim} />
      {prediction && <PredictionLine flight={prediction} />}
      {/* No polar clamp: ground-level presets look slightly upward, and the
          camera is meant to fly anywhere. */}
      <OrbitControls makeDefault minDistance={0.2} maxDistance={60} />
      <CameraRig presetId={cameraId} />
    </Canvas>
  );
}
