import type { Session } from './types';

const KEY = 'clv_session_v1';

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    if (s && s.roomCode && s.playerId && s.secret) return s;
  } catch {
    /* localStorage no disponible */
  }
  return null;
}

export function saveSession(s: Session): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* modo privado o almacenamiento lleno: seguimos en memoria */
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nada */
  }
}

// Inicio de la cuenta en "Cada uno a su ritmo" (epoch ms), para sobrevivir a una recarga
const soloKey = (code: string, round: number) => `clv_solo_${code}_${round}`;

export function saveSoloStart(code: string, round: number, epochMs: number) {
  try {
    localStorage.setItem(soloKey(code, round), String(epochMs));
  } catch {
    /* nada */
  }
}

export function loadSoloStart(code: string, round: number): number | null {
  try {
    const v = localStorage.getItem(soloKey(code, round));
    return v ? Number(v) : null;
  } catch {
    return null;
  }
}

export function clearSoloStarts(code: string) {
  try {
    const prefix = `clv_solo_${code}_`;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) localStorage.removeItem(k);
    }
  } catch {
    /* nada */
  }
}
