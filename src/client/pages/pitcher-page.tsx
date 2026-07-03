/**
 * Pitcher Lab — a deterministic pitching-machine simulation.
 *
 * The release variables (velocity direction/magnitude, spin axis/rate, seam
 * orientation) and the physical coefficients fully determine the flight;
 * because the engine is a fixed-step pure function, the predicted trajectory
 * overlay is not an approximation but exactly what the live throw will do.
 */
import { useMemo, useState } from 'react';

import {
  BASEBALL_FIELD,
  createReleaseState,
  predictFlight,
  type PredictedFlight,
} from '@shared/pitcher/physics';

import { useI18n } from '../i18n/locale-context';
import { DEFAULT_CAMERA, toReleaseInput, type CameraPresetId } from '../pitcher/config';
import { PitcherControls } from '../pitcher/controls';
import { PitcherScene } from '../pitcher/scene';
import { usePitcherSim, type SimLogEntry } from '../pitcher/use-pitcher';
import { TESTID } from '../testing/testids';
import { Button } from '../ui/button';

function EventLog({ log }: { log: SimLogEntry[] }) {
  const { t } = useI18n();
  return (
    <div data-testid={TESTID.pitcher.eventLog}>
      <h4 className="pitcher-readout__subtitle">{t('pitcher.events')}</h4>
      {log.length === 0 ? (
        <p className="muted pitcher-readout__empty">{t('pitcher.events.empty')}</p>
      ) : (
        <ol className="pitcher-events">
          {log
            .slice()
            .reverse()
            .map((entry, index) => {
              const { event } = entry;
              let text: string;
              switch (event.type) {
                case 'release':
                  text = t('pitcher.event.release');
                  break;
                case 'plate':
                  text = t('pitcher.event.plate', {
                    verdict: t(
                      event.verdict === 'strike'
                        ? 'pitcher.verdict.strike'
                        : 'pitcher.verdict.ball',
                    ),
                    x: (event.x * 100).toFixed(0),
                    z: (event.z * 100).toFixed(0),
                    speed: (event.speed * 3.6).toFixed(1),
                  });
                  break;
                case 'ground':
                  text = t('pitcher.event.ground', { y: event.y.toFixed(1) });
                  break;
                case 'end':
                  text = t(
                    event.reason === 'caught' ? 'pitcher.event.caught' : 'pitcher.event.stopped',
                  );
                  break;
              }
              return (
                <li key={`${entry.time}-${index}`}>
                  <code>{entry.time.toFixed(2)}s</code> {text}
                </li>
              );
            })}
        </ol>
      )}
    </div>
  );
}

function PlateReadout({
  prediction,
  breakValues,
}: {
  prediction: PredictedFlight;
  breakValues: { h: number; v: number } | null;
}) {
  const { t } = useI18n();
  const plate = prediction.plate;
  if (!plate) return <p className="muted pitcher-readout__empty">{t('pitcher.plate.none')}</p>;
  const plateTime = prediction.events.find((e) => e.event.type === 'plate')?.time ?? 0;
  return (
    <ul className="pitcher-readout__list" data-testid={TESTID.pitcher.plateReadout}>
      <li className="pitcher-readout__row">
        <span>{t('pitcher.plate.verdict')}</span>
        <code>
          {t(plate.verdict === 'strike' ? 'pitcher.verdict.strike' : 'pitcher.verdict.ball')}
        </code>
      </li>
      <li className="pitcher-readout__row">
        <span>{t('pitcher.plate.location')}</span>
        <code>
          x {(plate.x * 100).toFixed(0)} cm · z {(plate.z * 100).toFixed(0)} cm
        </code>
      </li>
      <li className="pitcher-readout__row">
        <span>{t('pitcher.plate.speed')}</span>
        <code>
          {(plate.speed * 3.6).toFixed(1)} km/h · {plateTime.toFixed(3)} s
        </code>
      </li>
      {breakValues && (
        <li className="pitcher-readout__row">
          <span>{t('pitcher.plate.break')}</span>
          <code>
            H {(breakValues.h * 100).toFixed(1)} cm · V {(breakValues.v * 100).toFixed(1)} cm
          </code>
        </li>
      )}
    </ul>
  );
}

export function PitcherPage() {
  const { t } = useI18n();
  const sim = usePitcherSim();
  const [showPrediction, setShowPrediction] = useState(true);
  const [cameraId, setCameraId] = useState<CameraPresetId>(DEFAULT_CAMERA);

  // Exact preview: run the same deterministic engine on the current release
  // variables. Recomputed on every slider change.
  const prediction = useMemo(() => {
    if (sim.phase !== 'idle') return null;
    const state = createReleaseState(toReleaseInput(sim.release), BASEBALL_FIELD);
    return predictFlight(state, BASEBALL_FIELD, sim.physics);
  }, [sim.phase, sim.release, sim.physics]);

  // Movement ("break"): plate-crossing shift versus the same pitch with the
  // orientation-dependent forces (Magnus + seam) turned off.
  const breakValues = useMemo(() => {
    if (!prediction?.plate) return null;
    const state = createReleaseState(toReleaseInput(sim.release), BASEBALL_FIELD);
    const baseline = predictFlight(state, BASEBALL_FIELD, {
      ...sim.physics,
      liftCoefficient: 0,
      seamCoefficient: 0,
    });
    if (!baseline.plate) return null;
    return {
      h: prediction.plate.x - baseline.plate.x,
      v: prediction.plate.z - baseline.plate.z,
    };
  }, [prediction, sim.release, sim.physics]);

  const speed = Math.hypot(
    sim.snapshot.velocity.x,
    sim.snapshot.velocity.y,
    sim.snapshot.velocity.z,
  );
  const spinRpm =
    (Math.hypot(sim.snapshot.spin.x, sim.snapshot.spin.y, sim.snapshot.spin.z) * 60) /
    (2 * Math.PI);

  return (
    <section className="pitcher-page" data-testid={TESTID.pitcher.page}>
      <header className="pitcher-header">
        <h2>{t('pitcher.title')}</h2>
        <p className="muted">{t('pitcher.description')}</p>
      </header>
      <div className="pitcher-layout">
        <div className="pitcher-canvas" data-testid={TESTID.pitcher.canvas}>
          <PitcherScene
            sim={sim}
            prediction={showPrediction ? prediction : null}
            cameraId={cameraId}
          />
          <div className="pitcher-canvas__overlay">
            <Button
              testId={TESTID.pitcher.canvasThrow}
              onClick={sim.throwPitch}
              disabled={sim.phase !== 'idle'}
            >
              {t('pitcher.throw')}
            </Button>
          </div>
        </div>
        <div className="pitcher-side">
          <PitcherControls
            sim={sim}
            showPrediction={showPrediction}
            onShowPredictionChange={setShowPrediction}
            cameraId={cameraId}
            onCameraChange={setCameraId}
          />
          <section className="pitcher-group pitcher-readout">
            <h3>{t('pitcher.group.state')}</h3>
            <p className="muted pitcher-readout__time">
              {t('pitcher.simTime')}: <code>{sim.simTime.toFixed(3)}s</code>
            </p>
            <ul className="pitcher-readout__list">
              <li className="pitcher-readout__row" data-testid={TESTID.pitcher.ballState}>
                <span>{t('pitcher.ballState')}</span>
                <code>
                  v {(speed * 3.6).toFixed(1)} km/h · ω {spinRpm.toFixed(0)} rpm
                </code>
              </li>
            </ul>
            <h4 className="pitcher-readout__subtitle">{t('pitcher.plate.title')}</h4>
            {prediction ? (
              <PlateReadout prediction={prediction} breakValues={breakValues} />
            ) : (
              <p className="muted pitcher-readout__empty">{t('pitcher.plate.running')}</p>
            )}
            <EventLog log={sim.log} />
          </section>
        </div>
      </div>
    </section>
  );
}
