/** 15000 → { mm: '00', ss: '15', ms: '000' } (minutos sin tope: 125000 → 02:05.000) */
export function splitTime(ms: number) {
  const v = Math.max(0, Math.round(ms));
  const m = Math.floor(v / 60000);
  const s = Math.floor((v % 60000) / 1000);
  const r = v % 1000;
  return { mm: String(m).padStart(2, '0'), ss: String(s).padStart(2, '0'), ms: String(r).padStart(3, '0') };
}

/** 15000 → "00:15.000" */
export function formatTime(ms: number) {
  const t = splitTime(ms);
  return `${t.mm}:${t.ss}.${t.ms}`;
}

/** Duración en lenguaje natural: 15000 → "15 s", 90 → "0,09 s", 125000 → "2 min 5 s" */
export function humanTime(ms: number): string {
  if (ms >= 60000) {
    const m = Math.floor(ms / 60000);
    const rest = ms - m * 60000;
    return rest ? `${m} min ${humanTime(rest)}` : `${m} min`;
  }
  const s = ms / 1000;
  const txt = Number.isInteger(s) ? String(s) : s.toFixed(3).replace(/0+$/, '');
  return `${txt.replace('.', ',')} s`;
}

/** Error con signo en segundos con milésimas: 420 → "+0,420 s", -1100 → "−1,100 s" */
export function formatErr(err: number) {
  const sign = err > 0 ? '+' : err < 0 ? '−' : '±';
  return `${sign}${(Math.abs(err) / 1000).toFixed(3).replace('.', ',')} s`;
}

/** "3,5" o "3.5" segundos → 3500 ms (null si no es un número) */
export function parseSeconds(txt: string): number | null {
  const v = Number(txt.trim().replace(',', '.'));
  if (!Number.isFinite(v)) return null;
  return Math.round(v * 1000);
}

/** 3500 → "3,5" */
export function secondsText(ms: number) {
  return String(ms / 1000).replace('.', ',');
}
