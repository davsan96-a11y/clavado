import { useRef, useState } from 'react';

/** Escala de la barrita: de 0,1 a 1 billón (log10 de -1 a 12) */
export const MIN_LOG = -1;
export const MAX_LOG = 12;
/** Píxeles de arrastre por cada ×10 */
const PX_PER_DECADE = 70;

/** Redondea a 2 cifras significativas (3 si el número empieza por 1: 120, 150…) */
export function roundSig(v: number) {
  if (v <= 0) return 0;
  const e = Math.floor(Math.log10(v));
  const digits = v / 10 ** e < 2 ? 3 : 2;
  const f = 10 ** (e - digits + 1);
  return Number((Math.round(v / f) * f).toPrecision(digits));
}

const fmt = (n: number, max = 1) => n.toLocaleString('es-ES', { maximumFractionDigits: max });

/** 3.400.000 → "3,4 millones"; 12.000 → "12.000"; 0,5 → "0,5" */
export function bigWords(v: number) {
  if (v >= 1e12) return `${fmt(v / 1e12)} ${v / 1e12 === 1 ? 'billón' : 'billones'}`;
  if (v >= 1e9) return `${fmt(v / 1e9)} mil millones`;
  if (v >= 1e6) return `${fmt(v / 1e6)} ${v / 1e6 === 1 ? 'millón' : 'millones'}`;
  return fmt(v, 2);
}

const MARKS = [
  [0, '1'],
  [1, '10'],
  [2, '100'],
  [3, '1.000'],
  [4, '10 mil'],
  [5, '100 mil'],
  [6, '1 millón'],
  [7, '10 mill.'],
  [8, '100 mill.'],
  [9, 'mil mill.'],
  [10, '10 mil mill.'],
  [11, '100 mil mill.'],
  [12, '1 billón'],
] as const;

/**
 * A ojo: barrita vertical. Arrastra hacia arriba para números más grandes (cada 70 px es ×10)
 * y hacia abajo para más pequeños. Las flechas afinan la cifra.
 */
export function Estimator({ unit, onSend, busy }: { unit?: string | null; onSend: (v: number) => void; busy: boolean }) {
  const [lg, setLg] = useState(2);
  const drag = useRef<{ y: number; lg: number } | null>(null);
  const value = roundSig(10 ** lg);
  const clamp = (x: number) => Math.min(MAX_LOG, Math.max(MIN_LOG, x));

  const nudge = (dir: 1 | -1) => {
    // Siguiente valor redondeado hacia arriba o abajo
    const e = Math.floor(Math.log10(value));
    const step = 10 ** (e - (value / 10 ** e < 2 ? 2 : 1));
    let next = roundSig(value + dir * step);
    if (next <= 0) next = roundSig(value / 2);
    setLg(clamp(Math.log10(next)));
  };

  const pct = ((lg - MIN_LOG) / (MAX_LOG - MIN_LOG)) * 100;

  return (
    <div className="estimator">
      <div className="est-value" data-testid="est-value" aria-live="polite">
        <b>{bigWords(value)}</b>
        {unit && <span className="answer-unit"> {unit}</span>}
      </div>
      <div className="est-body">
        <div
          className="est-pad"
          role="slider"
          tabIndex={0}
          aria-label="Desliza para elegir la cifra"
          aria-valuemin={0}
          aria-valuemax={1e12}
          aria-valuenow={value}
          aria-valuetext={bigWords(value)}
          data-testid="slider"
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            drag.current = { y: e.clientY, lg };
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            setLg(clamp(drag.current.lg + (drag.current.y - e.clientY) / PX_PER_DECADE));
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') setLg((x) => clamp(x + 0.05));
            else if (e.key === 'ArrowDown') setLg((x) => clamp(x - 0.05));
            else if (e.key === 'PageUp') setLg((x) => clamp(x + 1));
            else if (e.key === 'PageDown') setLg((x) => clamp(x - 1));
            else return;
            e.preventDefault();
          }}
        >
          <span className="est-hint">▲ más</span>
          <span className="est-grip" aria-hidden="true">
            ☰
          </span>
          <span className="est-hint">▼ menos</span>
        </div>
        <div className="est-bar" aria-hidden="true">
          <div className="est-fill" style={{ height: `calc(${pct * 0.92}% + 4%)` }} />
          {MARKS.map(([m, l]) => (
            <span key={m} className="est-mark" style={{ bottom: `calc(${((m - MIN_LOG) / (MAX_LOG - MIN_LOG)) * 92}% + 4%)` }}>
              {l}
            </span>
          ))}
        </div>
      </div>
      <div className="est-fine">
        <button type="button" className="btn btn-soft" aria-label="Un poco menos" onClick={() => nudge(-1)}>
          − un poco
        </button>
        <button type="button" className="btn btn-soft" aria-label="Un poco más" onClick={() => nudge(1)}>
          + un poco
        </button>
      </div>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onSend(value)}>
        Enviar {bigWords(value)}
      </button>
    </div>
  );
}
