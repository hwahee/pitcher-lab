/**
 * Control panel: pitch presets, every release / physics variable as a
 * slider, plus transport controls (throw / pause / step / reset) and the
 * viewpoint picker. Pure presentation — all state lives in usePitcherSim.
 *
 * Pitch presets are deliberately UI-only: pressing one just writes its
 * stored values into the release variables. The engine only ever sees the
 * variables themselves.
 */
import type { MessageKey } from '@shared/i18n';
import { DEFAULT_PARAMS, type PhysicsParams } from '@shared/pitcher/physics';

import { useI18n } from '../i18n/locale-context';
import { TESTID } from '../testing/testids';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Select } from '../ui/select';
import { CAMERA_PRESETS, PITCH_PRESETS, type CameraPresetId, type ReleaseSettings } from './config';
import type { PitcherSim } from './use-pitcher';

function SliderRow({
  name,
  labelKey,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  name: string;
  labelKey: MessageKey;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const { t } = useI18n();
  const label = t(labelKey);
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return (
    <label className="pitcher-slider">
      <span className="pitcher-slider__label">{label}</span>
      <input
        type="range"
        data-testid={TESTID.pitcher.control(name)}
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="pitcher-slider__value">
        {value.toFixed(decimals)}
        {unit ? ` ${unit}` : ''}
      </span>
    </label>
  );
}

interface ReleaseSliderSpec {
  key: keyof ReleaseSettings;
  labelKey: MessageKey;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const RELEASE_SLIDERS: readonly ReleaseSliderSpec[] = [
  { key: 'speedKmh', labelKey: 'pitcher.speed', min: 60, max: 170, step: 0.5, unit: 'km/h' },
  { key: 'azimuthDeg', labelKey: 'pitcher.azimuth', min: -6, max: 6, step: 0.1, unit: '°' },
  { key: 'elevationDeg', labelKey: 'pitcher.elevation', min: -10, max: 10, step: 0.1, unit: '°' },
  {
    key: 'releaseSide',
    labelKey: 'pitcher.releaseSide',
    min: -1.2,
    max: 1.2,
    step: 0.05,
    unit: 'm',
  },
  {
    key: 'releaseHeight',
    labelKey: 'pitcher.releaseHeight',
    min: 1.2,
    max: 2.3,
    step: 0.05,
    unit: 'm',
  },
  {
    key: 'releaseExtension',
    labelKey: 'pitcher.releaseExtension',
    min: 0,
    max: 2.5,
    step: 0.05,
    unit: 'm',
  },
];

const SPIN_SLIDERS: readonly ReleaseSliderSpec[] = [
  { key: 'spinRpm', labelKey: 'pitcher.spinRpm', min: 0, max: 3200, step: 25, unit: 'rpm' },
  {
    key: 'spinDirectionDeg',
    labelKey: 'pitcher.spinDirection',
    min: 0,
    max: 360,
    step: 5,
    unit: '°',
  },
  { key: 'gyroDeg', labelKey: 'pitcher.gyro', min: -90, max: 90, step: 5, unit: '°' },
  { key: 'seamAngleDeg', labelKey: 'pitcher.seamAngle', min: 0, max: 360, step: 5, unit: '°' },
];

interface PhysicsSliderSpec {
  key: keyof PhysicsParams;
  labelKey: MessageKey;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const PHYSICS_SLIDERS: readonly PhysicsSliderSpec[] = [
  { key: 'airDensity', labelKey: 'pitcher.airDensity', min: 0, max: 2, step: 0.025, unit: 'kg/m³' },
  { key: 'dragCoefficient', labelKey: 'pitcher.dragCoefficient', min: 0, max: 0.8, step: 0.01 },
  { key: 'liftCoefficient', labelKey: 'pitcher.liftCoefficient', min: 0, max: 2, step: 0.05 },
  { key: 'seamCoefficient', labelKey: 'pitcher.seamCoefficient', min: 0, max: 0.8, step: 0.02 },
  { key: 'gravity', labelKey: 'pitcher.gravity', min: 0, max: 20, step: 0.1, unit: 'm/s²' },
  { key: 'groundRestitution', labelKey: 'pitcher.groundRestitution', min: 0, max: 0.9, step: 0.02 },
  { key: 'groundFriction', labelKey: 'pitcher.groundFriction', min: 0, max: 0.8, step: 0.02 },
];

export function PitcherControls({
  sim,
  showPrediction,
  onShowPredictionChange,
  cameraId,
  onCameraChange,
}: {
  sim: PitcherSim;
  showPrediction: boolean;
  onShowPredictionChange: (show: boolean) => void;
  cameraId: CameraPresetId;
  onCameraChange: (camera: CameraPresetId) => void;
}) {
  const { t } = useI18n();
  const { phase, release, setRelease, physics, setPhysics } = sim;

  return (
    <div className="pitcher-panel">
      <section className="pitcher-group">
        <h3>{t('pitcher.group.presets')}</h3>
        <p className="muted pitcher-group__hint">{t('pitcher.presets.hint')}</p>
        <div className="pitcher-actions">
          {PITCH_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              variant="secondary"
              testId={TESTID.pitcher.preset(preset.id)}
              onClick={() => setRelease({ ...preset.settings })}
            >
              {t(preset.labelKey)}
            </Button>
          ))}
        </div>
      </section>

      <section className="pitcher-group">
        <h3>{t('pitcher.group.release')}</h3>
        {RELEASE_SLIDERS.map((spec) => (
          <SliderRow
            key={spec.key}
            name={spec.key}
            labelKey={spec.labelKey}
            value={release[spec.key]}
            min={spec.min}
            max={spec.max}
            step={spec.step}
            unit={spec.unit}
            onChange={(value) => setRelease({ ...release, [spec.key]: value })}
          />
        ))}
      </section>

      <section className="pitcher-group">
        <h3>{t('pitcher.group.spin')}</h3>
        {SPIN_SLIDERS.map((spec) => (
          <SliderRow
            key={spec.key}
            name={spec.key}
            labelKey={spec.labelKey}
            value={release[spec.key]}
            min={spec.min}
            max={spec.max}
            step={spec.step}
            unit={spec.unit}
            onChange={(value) => setRelease({ ...release, [spec.key]: value })}
          />
        ))}
        <div className="pitcher-actions">
          <Button
            testId={TESTID.pitcher.throw}
            onClick={sim.throwPitch}
            disabled={phase !== 'idle'}
          >
            {t('pitcher.throw')}
          </Button>
          <Button
            variant="secondary"
            testId={TESTID.pitcher.pause}
            onClick={sim.togglePause}
            disabled={phase === 'idle'}
          >
            {phase === 'paused' ? t('pitcher.resume') : t('pitcher.pause')}
          </Button>
          <Button
            variant="secondary"
            testId={TESTID.pitcher.step}
            onClick={sim.stepOnce}
            disabled={phase !== 'paused'}
          >
            {t('pitcher.step')}
          </Button>
          <Button variant="ghost" testId={TESTID.pitcher.reset} onClick={sim.reset}>
            {t('pitcher.reset')}
          </Button>
        </div>
      </section>

      <section className="pitcher-group">
        <h3>{t('pitcher.group.physics')}</h3>
        {PHYSICS_SLIDERS.map((spec) => (
          <SliderRow
            key={spec.key}
            name={spec.key}
            labelKey={spec.labelKey}
            value={physics[spec.key]}
            min={spec.min}
            max={spec.max}
            step={spec.step}
            unit={spec.unit}
            onChange={(value) => setPhysics({ ...physics, [spec.key]: value })}
          />
        ))}
        <div className="pitcher-actions">
          <Button
            variant="ghost"
            testId={TESTID.pitcher.resetPhysics}
            onClick={() => setPhysics(DEFAULT_PARAMS)}
          >
            {t('pitcher.resetPhysics')}
          </Button>
        </div>
      </section>

      <section className="pitcher-group">
        <h3>{t('pitcher.group.simulation')}</h3>
        <SliderRow
          name="sim-speed"
          labelKey="pitcher.simSpeed"
          value={sim.simSpeed}
          min={0.05}
          max={2}
          step={0.05}
          unit="×"
          onChange={sim.setSimSpeed}
        />
        <Checkbox
          label={t('pitcher.showPrediction')}
          checked={showPrediction}
          onChange={onShowPredictionChange}
          testId={TESTID.pitcher.showPrediction}
        />
        <Select
          label={t('pitcher.camera')}
          value={cameraId}
          options={CAMERA_PRESETS.map((preset) => ({
            value: preset.id,
            label: t(preset.labelKey),
          }))}
          onChange={onCameraChange}
          testId={TESTID.pitcher.camera}
        />
      </section>
    </div>
  );
}
