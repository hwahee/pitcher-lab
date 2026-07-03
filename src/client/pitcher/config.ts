/**
 * Pitcher page configuration: the release-variable defaults, the pitch-type
 * presets and the camera viewpoints. Physics itself lives in
 * @shared/pitcher/physics — this file only fixes concrete scenarios.
 *
 * Pitch presets are a pure UI affordance: applying one simply overwrites the
 * release variables with stored values. The engine never sees a "pitch
 * type" — only the physical variables.
 */
import type { MessageKey } from '@shared/i18n';
import type { ReleaseInput } from '@shared/pitcher/physics';

/** Release variables exactly as the UI edits them (degrees, rpm). */
export interface ReleaseSettings {
  /** km/h — the UI unit for pitch speed; the engine works in m/s. */
  speedKmh: number;
  /** degrees; 0 = straight at the plate, > 0 aims toward +x (catcher's right). */
  azimuthDeg: number;
  /** degrees; > 0 aims upward. */
  elevationDeg: number;
  /** m; > 0 releases from the catcher's right (a RHP releases from < 0). */
  releaseSide: number;
  /** m above the ground. */
  releaseHeight: number;
  /** m in front of the rubber. */
  releaseExtension: number;
  /** rpm */
  spinRpm: number;
  /** degrees; 0 = pure backspin, 90 = breaks toward +x, 180 = topspin. */
  spinDirectionDeg: number;
  /** degrees; ±90 = pure gyro spin (no Magnus). */
  gyroDeg: number;
  /** degrees; initial seam orientation about the flight axis. */
  seamAngleDeg: number;
}

/** Maps the UI release settings onto the engine's release variables. */
export function toReleaseInput(settings: ReleaseSettings): ReleaseInput {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  return {
    speed: settings.speedKmh / 3.6,
    azimuthRad: rad(settings.azimuthDeg),
    elevationRad: rad(settings.elevationDeg),
    releaseSide: settings.releaseSide,
    releaseHeight: settings.releaseHeight,
    releaseExtension: settings.releaseExtension,
    spinRate: (settings.spinRpm * 2 * Math.PI) / 60,
    spinDirectionRad: rad(settings.spinDirectionDeg),
    gyroRad: rad(settings.gyroDeg),
    seamAngleRad: rad(settings.seamAngleDeg),
  };
}

type PitchPresetId =
  | 'fourSeam'
  | 'twoSeam'
  | 'cutter'
  | 'slider'
  | 'curveball'
  | 'changeup'
  | 'splitter'
  | 'knuckleball';

export interface PitchPreset {
  id: PitchPresetId;
  labelKey: MessageKey;
  /** The stored release variables this preset writes into the sliders. */
  settings: ReleaseSettings;
}

/** Shared release-point geometry of a right-handed pitcher. */
const RHP = { releaseSide: -0.5, releaseHeight: 1.8, releaseExtension: 1.8 };

/**
 * Aim angles are pre-solved (with DEFAULT_PARAMS) so every preset crosses
 * the strike zone; they are ordinary variable values, nothing more.
 */
export const PITCH_PRESETS: readonly PitchPreset[] = [
  {
    id: 'fourSeam',
    labelKey: 'pitcher.preset.fourSeam',
    settings: {
      ...RHP,
      speedKmh: 153,
      azimuthDeg: 2,
      elevationDeg: -1.7,
      spinRpm: 2250,
      spinDirectionDeg: 350,
      gyroDeg: 5,
      seamAngleDeg: 0,
    },
  },
  {
    id: 'twoSeam',
    labelKey: 'pitcher.preset.twoSeam',
    settings: {
      ...RHP,
      speedKmh: 147.5,
      azimuthDeg: 1.6,
      elevationDeg: -1.3,
      spinRpm: 2100,
      spinDirectionDeg: 320,
      gyroDeg: 15,
      seamAngleDeg: 0,
    },
  },
  {
    id: 'cutter',
    labelKey: 'pitcher.preset.cutter',
    settings: {
      ...RHP,
      speedKmh: 144,
      azimuthDeg: 1.1,
      elevationDeg: -2.3,
      spinRpm: 2300,
      spinDirectionDeg: 25,
      gyroDeg: 30,
      seamAngleDeg: 0,
    },
  },
  {
    id: 'slider',
    labelKey: 'pitcher.preset.slider',
    settings: {
      ...RHP,
      speedKmh: 135,
      azimuthDeg: 0.9,
      elevationDeg: -0.6,
      spinRpm: 2400,
      spinDirectionDeg: 100,
      gyroDeg: 60,
      seamAngleDeg: 0,
    },
  },
  {
    id: 'curveball',
    labelKey: 'pitcher.preset.curveball',
    settings: {
      ...RHP,
      speedKmh: 122.5,
      azimuthDeg: 0.5,
      elevationDeg: 2.6,
      spinRpm: 2500,
      spinDirectionDeg: 150,
      gyroDeg: 10,
      seamAngleDeg: 0,
    },
  },
  {
    id: 'changeup',
    labelKey: 'pitcher.preset.changeup',
    settings: {
      ...RHP,
      speedKmh: 133,
      azimuthDeg: 1.5,
      elevationDeg: -0.8,
      spinRpm: 1650,
      spinDirectionDeg: 305,
      gyroDeg: 20,
      seamAngleDeg: 0,
    },
  },
  {
    id: 'splitter',
    labelKey: 'pitcher.preset.splitter',
    settings: {
      ...RHP,
      speedKmh: 138.5,
      azimuthDeg: 1.9,
      elevationDeg: -1.4,
      spinRpm: 1000,
      spinDirectionDeg: 340,
      gyroDeg: 15,
      seamAngleDeg: 0,
    },
  },
  {
    id: 'knuckleball',
    labelKey: 'pitcher.preset.knuckleball',
    settings: {
      ...RHP,
      speedKmh: 104.5,
      azimuthDeg: 0.4,
      elevationDeg: 2.3,
      spinRpm: 25,
      spinDirectionDeg: 0,
      gyroDeg: 0,
      seamAngleDeg: 0,
    },
  },
];

export const DEFAULT_RELEASE: ReleaseSettings = PITCH_PRESETS[0]!.settings;

export type CameraPresetId = 'batter' | 'catcher' | 'umpire' | 'pitcher' | 'side' | 'overhead';

export interface CameraPreset {
  id: CameraPresetId;
  labelKey: MessageKey;
  /** Field coordinates (x, y, z-up) — the scene maps them to three.js. */
  position: readonly [number, number, number];
  target: readonly [number, number, number];
}

/**
 * Viewpoint presets. The default is the right-handed batter (standing on
 * the −x side of the plate, i.e. the third-base side, eyes on the release
 * point). Every preset is just a starting pose — the orbit controls stay
 * live, so the camera can fly anywhere from any preset.
 */
export const CAMERA_PRESETS: readonly CameraPreset[] = [
  {
    id: 'batter',
    labelKey: 'pitcher.camera.batter',
    position: [-1.05, 0.1, 1.65],
    target: [-0.35, 8, 1.35],
  },
  {
    id: 'catcher',
    labelKey: 'pitcher.camera.catcher',
    position: [0, -1.35, 1.0],
    target: [-0.5, 16.6, 1.7],
  },
  {
    id: 'umpire',
    labelKey: 'pitcher.camera.umpire',
    position: [0.15, -2.1, 1.6],
    target: [-0.3, 16.6, 1.4],
  },
  {
    id: 'pitcher',
    labelKey: 'pitcher.camera.pitcher',
    position: [0, 19.7, 1.9],
    target: [0, 0.43, 0.9],
  },
  {
    id: 'side',
    labelKey: 'pitcher.camera.side',
    position: [10.5, 9.2, 2.6],
    target: [0, 9.2, 1.2],
  },
  {
    id: 'overhead',
    labelKey: 'pitcher.camera.overhead',
    position: [0, 9.2, 20],
    target: [0, 9.2, 0],
  },
];

export const DEFAULT_CAMERA: CameraPresetId = 'batter';

export function cameraPreset(id: CameraPresetId): CameraPreset {
  const preset = CAMERA_PRESETS.find((c) => c.id === id);
  if (!preset) throw new Error(`unknown camera preset: ${id}`);
  return preset;
}
