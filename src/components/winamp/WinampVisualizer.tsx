import React, { useEffect, useRef } from 'react';
import { createBackgroundInterval } from '../../engine/workerTimer';

export type VisualizerMode = 'spectrum' | 'oscilloscope' | 'off';

interface WinampVisualizerProps {
  isPlaying: boolean;
  isPodcast: boolean;
  visMode: VisualizerMode;
  onCycleVisMode: () => void;
}

const NUM_BARS = 19;
const CANVAS_W = 76;
const CANVAS_H = 16;

const BAR_GRADIENT =
  'linear-gradient(to top, #00e800 0%, #52ff00 35%, #ffe600 68%, #ff8000 86%, #ff1800 100%)';

export const WinampVisualizer: React.FC<WinampVisualizerProps> = ({
  isPlaying,
  isPodcast,
  visMode,
  onCycleVisMode,
}) => {
  const barDivsRef = useRef<Array<HTMLDivElement | null>>([]);
  const peakDivsRef = useRef<Array<HTMLDivElement | null>>([]);
  const oscLineRef = useRef<SVGPolylineElement | null>(null);

  const barsRef = useRef<number[]>(new Array(NUM_BARS).fill(0));
  const targetsRef = useRef<number[]>(new Array(NUM_BARS).fill(0));
  const peaksRef = useRef<number[]>(new Array(NUM_BARS).fill(0));
  const peakHoldRef = useRef<number[]>(new Array(NUM_BARS).fill(0));
  const nextImpulseRef = useRef<number>(0);
  const phaseRef = useRef<number>(0);

  useEffect(() => {
    if (visMode === 'off') return;

    let lastTime = Date.now();

    const tick = () => {
      const now = Date.now();
      const dt = Math.max(0.01, Math.min(0.08, (now - lastTime) / 1000));
      lastTime = now;
      phaseRef.current += dt;
      const t = phaseRef.current;

      if (visMode === 'spectrum') {
        const bars = barsRef.current;
        const targets = targetsRef.current;
        const peaks = peaksRef.current;
        const holds = peakHoldRef.current;

        if (isPlaying) {
          if (now >= nextImpulseRef.current) {
            nextImpulseRef.current = now + (isPodcast ? 140 : 115) + Math.random() * 35;

            if (!isPodcast) {
              const kick = 0.55 + 0.45 * Math.abs(Math.sin(t * 5.8));
              const snare = 0.35 + 0.65 * Math.random();
              for (let i = 0; i < NUM_BARS; i++) {
                if (i < 5) {
                  targets[i] = Math.min(1, kick * (0.65 + Math.random() * 0.35));
                } else if (i < 13) {
                  targets[i] = Math.min(0.95, snare * (0.45 + Math.random() * 0.55));
                } else {
                  targets[i] = Math.min(0.85, Math.random() * 0.85);
                }
              }
            } else {
              const talking = Math.sin(t * 3.7) * Math.cos(t * 2.1) > -0.25;
              for (let i = 0; i < NUM_BARS; i++) {
                if (!talking) {
                  targets[i] = 0.05 + Math.random() * 0.1;
                } else if (i >= 3 && i <= 11) {
                  targets[i] = 0.35 + Math.random() * 0.6;
                } else if (i < 3) {
                  targets[i] = 0.15 + Math.random() * 0.35;
                } else {
                  targets[i] = 0.05 + Math.random() * 0.25;
                }
              }
            }
          }
        } else {
          for (let i = 0; i < NUM_BARS; i++) {
            targets[i] = 0;
          }
        }

        for (let i = 0; i < NUM_BARS; i++) {
          const target = targets[i];
          if (target > bars[i]) {
            bars[i] = Math.min(1, bars[i] + (target - bars[i]) * Math.min(1, dt * 28));
          } else {
            bars[i] = Math.max(0, bars[i] - dt * 3.8);
          }

          const barHeightPx = Math.round(bars[i] * CANVAS_H);
          if (barHeightPx >= peaks[i]) {
            peaks[i] = barHeightPx;
            holds[i] = 0.28;
          } else if (holds[i] > 0) {
            holds[i] -= dt;
          } else {
            peaks[i] = Math.max(0, peaks[i] - dt * 18);
          }

          const barEl = barDivsRef.current[i];
          if (barEl) {
            barEl.style.height = `${barHeightPx}px`;
          }

          const peakEl = peakDivsRef.current[i];
          if (peakEl) {
            const peakRow = Math.round(peaks[i]);
            if (peakRow > 0) {
              peakEl.style.bottom = `${Math.min(CANVAS_H - 1, peakRow)}px`;
              peakEl.style.opacity = '1';
            } else {
              peakEl.style.opacity = '0';
            }
          }
        }
      } else if (visMode === 'oscilloscope') {
        const lineEl = oscLineRef.current;
        if (lineEl) {
          const midY = CANVAS_H / 2;
          const pts: string[] = [];
          for (let x = 0; x < CANVAS_W; x += 2) {
            let amp = 0;
            if (isPlaying) {
              const freq = !isPodcast ? 0.38 : 0.24;
              const speed = !isPodcast ? 16 : 9;
              const wave =
                Math.sin(x * freq + t * speed) * 0.6 +
                Math.sin(x * freq * 2.1 - t * speed * 1.4) * 0.4;
              amp = wave * (!isPodcast ? 6.5 : 4.2);
            }
            const y = Math.max(0, Math.min(CANVAS_H - 1, Math.round(midY + amp)));
            pts.push(`${x},${y}`);
          }
          lineEl.setAttribute('points', pts.join(' '));
        }
      }
    };

    tick();
    return createBackgroundInterval(tick, 33);
  }, [isPlaying, isPodcast, visMode]);

  return (
    <div
      onClick={onCycleVisMode}
      title="Click para cambiar visualizador (Espectro / Osciloscopio / Apagado)"
      className="cursor-pointer relative overflow-hidden"
      style={{ width: CANVAS_W, height: CANVAS_H, backgroundColor: '#000000' }}
    >
      {visMode === 'spectrum' &&
        Array.from({ length: NUM_BARS }, (_, i) => (
          <React.Fragment key={i}>
            <div
              ref={(el) => {
                barDivsRef.current[i] = el;
              }}
              style={{
                position: 'absolute',
                left: i * 4,
                bottom: 0,
                width: 3,
                height: 0,
                backgroundImage: BAR_GRADIENT,
                backgroundSize: `3px ${CANVAS_H}px`,
                backgroundPosition: 'bottom',
                backgroundRepeat: 'no-repeat',
              }}
            />
            <div
              ref={(el) => {
                peakDivsRef.current[i] = el;
              }}
              style={{
                position: 'absolute',
                left: i * 4,
                bottom: 0,
                width: 3,
                height: 1,
                backgroundColor: '#e0e4ec',
                opacity: 0,
              }}
            />
          </React.Fragment>
        ))}

      {visMode === 'oscilloscope' && (
        <svg
          width={CANVAS_W}
          height={CANVAS_H}
          viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
          shapeRendering="crispEdges"
          className="block"
        >
          <polyline
            ref={oscLineRef}
            fill="none"
            stroke="#00ff00"
            strokeWidth="1"
            points={`0,${CANVAS_H / 2} ${CANVAS_W},${CANVAS_H / 2}`}
          />
        </svg>
      )}
    </div>
  );
};
