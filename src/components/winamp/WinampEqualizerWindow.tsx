import React, { useState } from 'react';

interface WinampEqualizerWindowProps {
  onClose: () => void;
}

const BAND_LABELS = ['70', '180', '320', '600', '1K', '3K', '6K', '12K', '14K', '16K'];

export const WinampEqualizerWindow: React.FC<WinampEqualizerWindowProps> = ({ onClose }) => {
  const [shaded, setShaded] = useState(false);
  const [eqOn, setEqOn] = useState(true);
  const [autoOn, setAutoOn] = useState(false);
  const [preamp, setPreamp] = useState(50);
  const [bands, setBands] = useState<number[]>([50, 56, 54, 48, 46, 52, 58, 60, 56, 52]);

  const updateBand = (index: number, value: number) => {
    setBands((prev) => prev.map((v, i) => (i === index ? value : v)));
  };

  const resetFlat = () => {
    setPreamp(50);
    setBands(new Array(10).fill(50));
  };

  // Build SVG polyline points for the yellow EQ curve
  const splinePoints = bands
    .map((val, idx) => {
      const x = 6 + idx * 11;
      const y = 18 - (val / 100) * 16;
      return `${x},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className={`winamp-window winamp-eq-window ${shaded ? 'shaded' : ''}`}>
      {/* Titlebar */}
      <div className="winamp-titlebar">
        <div className="winamp-titlebar-bars" />
        <span className="winamp-titlebar-text">WINAMP EQUALIZER</span>
        <div className="winamp-titlebar-bars" />
        <button
          type="button"
          onClick={() => setShaded((s) => !s)}
          title={shaded ? 'Expandir' : 'Colapsar'}
          className="winamp-titlebar-btn"
        >
          ■
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Cerrar Ecualizador"
          className="winamp-titlebar-btn"
        >
          ×
        </button>
      </div>

      {!shaded && (
        <div className="relative" style={{ width: 273, height: 100 }}>
          {/* Top controls + spline graph */}
          <div className="flex items-center justify-between px-[12px] pt-[5px]">
            <div className="flex items-center gap-[2px]">
              <button
                type="button"
                onClick={() => setEqOn((v) => !v)}
                className={`winamp-btn ${eqOn ? 'is-pressed' : ''}`}
                style={{ width: 25, height: 12, fontSize: 6.5, fontWeight: 700, gap: 2 }}
              >
                <span className={`winamp-led ${eqOn ? 'on' : ''}`} />
                ON
              </button>
              <button
                type="button"
                onClick={() => setAutoOn((v) => !v)}
                className={`winamp-btn ${autoOn ? 'is-pressed' : ''}`}
                style={{ width: 32, height: 12, fontSize: 6.5, fontWeight: 700, gap: 2 }}
              >
                <span className={`winamp-led ${autoOn ? 'on' : ''}`} />
                AUTO
              </button>
            </div>

            {/* Yellow spline curve */}
            <div
              className="winamp-lcd"
              style={{ width: 113, height: 19, position: 'relative' }}
            >
              <svg width="111" height="17" viewBox="0 0 111 17">
                <line x1="0" y1="8.5" x2="111" y2="8.5" stroke="#2c2c44" strokeWidth="1" />
                <polyline
                  fill="none"
                  stroke={eqOn ? '#e8d818' : '#555530'}
                  strokeWidth="1.2"
                  points={splinePoints}
                />
              </svg>
            </div>

            <button
              type="button"
              onClick={resetFlat}
              title="Resetear a plano"
              className="winamp-btn"
              style={{ width: 44, height: 12, fontSize: 6.5, fontWeight: 700 }}
            >
              PRESETS
            </button>
          </div>

          {/* Sliders area */}
          <div className="flex items-end px-[14px] pt-[5px]" style={{ height: 74 }}>
            {/* Preamp */}
            <div className="flex flex-col items-center mr-[8px]">
              <VerticalEqSlider value={preamp} onChange={setPreamp} />
              <span className="text-[6px] text-[#c7ccd4] mt-[2px]">PREAMP</span>
            </div>

            {/* dB scale labels */}
            <div className="flex flex-col justify-between text-[6px] text-[#d9a84e] mr-[6px] pb-[10px]" style={{ height: 60 }}>
              <span>+12 db</span>
              <span>0 db</span>
              <span>-12 db</span>
            </div>

            {/* 10 bands */}
            <div className="flex items-end gap-[6px]">
              {BAND_LABELS.map((label, idx) => (
                <div key={label} className="flex flex-col items-center">
                  <VerticalEqSlider
                    value={bands[idx]}
                    onChange={(v) => updateBand(idx, v)}
                  />
                  <span className="text-[6px] text-[#c7ccd4] mt-[2px]">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const VerticalEqSlider: React.FC<{ value: number; onChange: (val: number) => void }> = ({
  value,
  onChange,
}) => {
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const ownerWin = el.ownerDocument.defaultView ?? window;
    const rect = el.getBoundingClientRect();
    const calc = (clientY: number) =>
      Math.round(Math.max(0, Math.min(100, (1 - (clientY - rect.top) / rect.height) * 100)));
    onChange(calc(e.clientY));
    const onMove = (ev: PointerEvent) => onChange(calc(ev.clientY));
    const onUp = () => {
      ownerWin.removeEventListener('pointermove', onMove);
      ownerWin.removeEventListener('pointerup', onUp);
    };
    ownerWin.addEventListener('pointermove', onMove);
    ownerWin.addEventListener('pointerup', onUp);
  };

  // Height 52px, thumb 9px -> max top = 43px
  const topPx = Math.round(((100 - value) / 100) * 43);
  const fillColor = value > 65 ? '#e86810' : value > 35 ? '#d8c818' : '#38b820';

  return (
    <div
      onPointerDown={handlePointerDown}
      className="winamp-bevel-inset relative cursor-pointer"
      style={{
        width: 8,
        height: 52,
        background: `linear-gradient(0deg, ${fillColor} ${value}%, #141422 ${value}%)`,
      }}
    >
      <div
        className="winamp-btn pointer-events-none"
        style={{
          position: 'absolute',
          left: -2,
          top: topPx,
          width: 10,
          height: 9,
          fontSize: 5,
        }}
      >
        =
      </div>
    </div>
  );
};
