import { api } from './api';

/**
 * Reloj del servidor en este móvil. Solo sirve para que el 0 de la cuenta atrás caiga a la vez en
 * todos los móviles: el tiempo que cuenta cada jugador se mide siempre en local.
 *   hora del servidor ≈ Date.now() + offset
 */
let offset = 0;
let bestRtt = Infinity;
let syncing: Promise<void> | null = null;

/** Estimación rápida a partir de `server_now` de get_state (mientras no hay una medida buena) */
export function roughSync(serverNow: number, rttGuess = 300) {
  if (bestRtt === Infinity) offset = serverNow + rttGuess / 2 - Date.now();
}

/** Varias llamadas a clv_now(); se queda con la de menor ida y vuelta */
export function syncClock(samples = 5): Promise<void> {
  if (syncing) return syncing;
  syncing = (async () => {
    let roundBest = Infinity;
    let roundOffset = offset;
    for (let i = 0; i < samples; i++) {
      try {
        const t0 = performance.now();
        const d0 = Date.now();
        const server = Number(await api.now());
        const rtt = performance.now() - t0;
        if (rtt < roundBest) {
          roundBest = rtt;
          roundOffset = server - (d0 + rtt / 2);
        }
      } catch {
        /* sin red: seguimos con la estimación anterior */
      }
    }
    // Una medida nueva solo sustituye a la anterior si no es mucho peor (red móvil irregular)
    if (roundBest < Infinity && (roundBest <= bestRtt * 1.5 || bestRtt === Infinity)) {
      bestRtt = Math.min(bestRtt, roundBest);
      offset = roundOffset;
    }
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

export const serverNow = () => Date.now() + offset;

/** Instante del servidor (ms epoch) → instante en el reloj de performance.now() de este móvil */
export function serverToPerf(serverMs: number) {
  return performance.now() + (serverMs - serverNow());
}

export const clockInfo = () => ({ offset, bestRtt });

/** ¿Hay ya una medida buena del reloj (no solo la estimación de get_state)? */
export const isSynced = () => bestRtt < Infinity;
