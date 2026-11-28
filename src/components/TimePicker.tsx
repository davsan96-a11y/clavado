import { useEffect, useState } from 'react';
import { formatTime, humanTime } from '../lib/time';

const PRESETS = [90, 500, 1000, 2500, 5000, 7777, 10000, 15000, 20000, 30000, 45000, 60000, 90000, 120000];

/** Selector MM:SS.mmm con botones + / − y atajos, limitado al rango de la sala */
export function TimePicker({
  value,
  onChange,
  min,
  max,
}: {
  value: number;
  onChange: (ms: number) => void;
  min: number;
  max: number;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  const m = Math.floor(value / 60000);
  const s = Math.floor((value % 60000) / 1000);
  const ms = value % 1000;
  const set = (mm: number, ss: number, mss: number) => onChange(clamp(mm * 60000 + ss * 1000 + mss));

  const cols: { label: string; val: number; width: number; step: number; apply: (v: number) => void }[] = [
    { label: 'min', val: m, width: 2, step: 1, apply: (v) => set(v, s, ms) },
    { label: 'seg', val: s, width: 2, step: 1, apply: (v) => set(m, Math.min(59, v), ms) },
    { label: 'milésimas', val: ms, width: 3, step: 100, apply: (v) => set(m, s, Math.min(999, v)) },
  ];

  return (
    <div className="picker">
      <div className="picker-cols">
        {cols.map((c, i) => (
          <div key={c.label} className="picker-col">
            <button
              type="button"
              className="picker-step"
              aria-label={`Más ${c.label}`}
              onClick={() => {
                const total = value + (i === 0 ? 60000 : i === 1 ? 1000 : 100);
                onChange(clamp(total));
              }}
            >
              ▲
            </button>
            <NumField value={c.val} width={c.width} label={c.label} onCommit={c.apply} />
            <button
              type="button"
              className="picker-step"
              aria-label={`Menos ${c.label}`}
              onClick={() => {
                const total = value - (i === 0 ? 60000 : i === 1 ? 1000 : 100);
                onChange(clamp(total));
              }}
            >
              ▼
            </button>
            <span className="picker-label">{c.label}</span>
            {i < 2 && <span className="picker-sep">{i === 0 ? ':' : '.'}</span>}
          </div>
        ))}
      </div>
      <p className="muted small center">
        Entre {humanTime(min)} y {humanTime(max)}
      </p>
      <div className="chips-row">
        {PRESETS.filter((p) => p >= min && p <= max).map((p) => (
          <button
            type="button"
            key={p}
            className={`chip chip-btn ${p === value ? 'chip-on' : ''}`}
            onClick={() => onChange(p)}
          >
            {formatTime(p)}
          </button>
        ))}
      </div>
    </div>
  );
}

function NumField({
  value,
  width,
  label,
  onCommit,
}: {
  value: number;
  width: number;
  label: string;
  onCommit: (v: number) => void;
}) {
  const [txt, setTxt] = useState(String(value).padStart(width, '0'));
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setTxt(String(value).padStart(width, '0'));
  }, [value, width, focus]);
  return (
    <input
      className="picker-input"
      value={txt}
      inputMode="numeric"
      aria-label={label}
      maxLength={width}
      onFocus={(e) => {
        setFocus(true);
        e.target.select();
      }}
      onChange={(e) => {
        const v = e.target.value.replace(/\D/g, '').slice(0, width);
        setTxt(v);
        if (v !== '') onCommit(Number(v));
      }}
      onBlur={() => setFocus(false)}
    />
  );
}
