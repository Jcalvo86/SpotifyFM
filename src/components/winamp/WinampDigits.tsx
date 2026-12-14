import React from 'react';
import type { RadioMode } from '../../types/radio';

interface WinampDigitsProps {
  mode: RadioMode;
  elapsedMs: number;
  durationMs: number;
  showRemaining: boolean;
  onToggleRemaining: () => void;
}

// 7-segment bitmask: [a(top), b(top-right), c(bottom-right), d(bottom), e(bottom-left), f(top-left), g(middle)]
const DIGIT_SEGMENTS: Record<string, [boolean, boolean, boolean, boolean, boolean, boolean, boolean]> = {
  '0': [true, true, true, true, true, true, false],
  '1': [false, true, true, false, false, false, false],
  '2': [true, true, false, true, true, false, true],
  '3': [true, true, true, true, false, false, true],
  '4': [false, true, true, false, false, true, true],
  '5': [true, false, true, true, false, true, true],
  '6': [true, false, true, true, true, true, true],
  '7': [true, true, true, false, false, false, false],
  '8': [true, true, true, true, true, true, true],
  '9': [true, true, true, true, false, true, true],
  '-': [false, false, false, false, false, false, true],
  ' ': [false, false, false, false, false, false, false],
};

const LIT = '#00ff00';
const DIM = '#002200';

const SevenSegmentDigit: React.FC<{ char: string }> = ({ char }) => {
  const segs = DIGIT_SEGMENTS[char] ?? DIGIT_SEGMENTS[' '];
  const [a, b, c, d, e, f, g] = segs;

  return (
    <svg width="9" height="13" viewBox="0 0 9 13" shapeRendering="crispEdges">
      {/* a: top */}
      <polygon points="1.5,0.5 7.5,0.5 6.5,2 2.5,2" fill={a ? LIT : DIM} />
      {/* b: top-right */}
      <polygon points="7.5,1 8.5,2 8.5,6 7,5.5 7,2.2" fill={b ? LIT : DIM} />
      {/* c: bottom-right */}
      <polygon points="7,7.5 8.5,7 8.5,11 7.5,12 7,10.8" fill={c ? LIT : DIM} />
      {/* d: bottom */}
      <polygon points="2.5,11 6.5,11 7.5,12.5 1.5,12.5" fill={d ? LIT : DIM} />
      {/* e: bottom-left */}
      <polygon points="0.5,7 2,7.5 2,10.8 1.5,12 0.5,11" fill={e ? LIT : DIM} />
      {/* f: top-left */}
      <polygon points="1.5,1 2,2.2 2,5.5 0.5,6 0.5,2" fill={f ? LIT : DIM} />
      {/* g: middle */}
      <polygon points="2,5.8 7,5.8 7.8,6.5 7,7.2 2,7.2 1.2,6.5" fill={g ? LIT : DIM} />
    </svg>
  );
};

export const WinampDigits: React.FC<WinampDigitsProps> = ({
  mode,
  elapsedMs,
  durationMs,
  showRemaining,
  onToggleRemaining,
}) => {
  const isPlaying = mode === 'PLAYING_MUSIC' || mode === 'PLAYING_PODCAST';
  const isPaused = mode === 'PAUSED';

  let displayMs = Math.max(0, elapsedMs);
  let isNegative = false;
  if (showRemaining && durationMs > 0) {
    displayMs = Math.max(0, durationMs - elapsedMs);
    isNegative = true;
  }

  const totalSec = Math.floor(displayMs / 1000);
  const mins = Math.min(99, Math.floor(totalSec / 60));
  const secs = totalSec % 60;

  const minStr = String(mins).padStart(2, '0');
  const secStr = String(secs).padStart(2, '0');

  return (
    <div
      onClick={onToggleRemaining}
      title={showRemaining ? 'Tiempo restante (click para ver transcurrido)' : 'Tiempo transcurrido (click para ver restante)'}
      className="flex items-center cursor-pointer select-none"
      style={{ height: 15 }}
    >
      {/* Status glyph + indicator dots */}
      <div className="flex items-center gap-[2px] mr-[4px]">
        <div className="flex flex-col gap-[2px]">
          <span
            className="block w-[2px] h-[2px]"
            style={{ backgroundColor: isPlaying ? '#00ff00' : '#003300' }}
          />
          <span
            className="block w-[2px] h-[2px]"
            style={{ backgroundColor: mode === 'ERROR' || mode === 'IDLE' ? '#ff3300' : '#331100' }}
          />
        </div>
        <svg width="7" height="9" viewBox="0 0 7 9" shapeRendering="crispEdges">
          {isPlaying && <polygon points="1,1 6,4.5 1,8" fill="#00ff00" />}
          {isPaused && (
            <>
              <rect x="1" y="1" width="2" height="7" fill="#ffd800" />
              <rect x="4" y="1" width="2" height="7" fill="#ffd800" />
            </>
          )}
          {!isPlaying && !isPaused && <rect x="1" y="2" width="5" height="5" fill="#d82020" />}
        </svg>
      </div>

      {/* Minus sign for remaining mode */}
      <div className="w-[5px] flex items-center justify-center mr-[1px]">
        {isNegative && (
          <svg width="5" height="2" viewBox="0 0 5 2" shapeRendering="crispEdges">
            <rect x="0" y="0" width="5" height="2" fill="#00ff00" />
          </svg>
        )}
      </div>

      {/* MM:SS */}
      <div className="flex items-center gap-[2px]">
        <SevenSegmentDigit char={minStr[0]} />
        <SevenSegmentDigit char={minStr[1]} />
        <svg width="3" height="13" viewBox="0 0 3 13" shapeRendering="crispEdges">
          <rect x="0.5" y="3" width="2" height="2" fill={LIT} />
          <rect x="0.5" y="8" width="2" height="2" fill={LIT} />
        </svg>
        <SevenSegmentDigit char={secStr[0]} />
        <SevenSegmentDigit char={secStr[1]} />
      </div>
    </div>
  );
};
