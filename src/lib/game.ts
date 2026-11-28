import type { GameMode, GameState, Player, Precision, RoundResult, Settings } from './types';

export const MODES: { id: GameMode; icon: string; name: string; desc: string }[] = [
  { id: 'classic', icon: '⏱️', name: 'Clásico', desc: 'Tiempos al azar en cada ronda' },
  { id: 'king', icon: '👑', name: 'Rey del tiempo', desc: 'Quien gana la ronda elige el siguiente tiempo' },
  { id: 'turns', icon: '🔁', name: 'Por turnos', desc: 'Cada ronda elige el tiempo un jugador' },
  { id: 'host', icon: '🎙️', name: 'El anfitrión elige', desc: 'El anfitrión pone el tiempo de cada ronda' },
  { id: 'ladder', icon: '📈', name: 'Escalera', desc: 'Los tiempos van creciendo ronda a ronda' },
  { id: 'elimination', icon: '💥', name: 'Eliminación', desc: 'El peor de cada ronda queda fuera' },
];

export const modeInfo = (m: GameMode) => MODES.find((x) => x.id === m) ?? MODES[0];

export const PRECISIONS: { id: Precision; label: string; example: string }[] = [
  { id: 'seconds', label: 'Segundos', example: '00:12.000' },
  { id: 'tenths', label: 'Décimas', example: '00:12.300' },
  { id: 'ms', label: 'Milésimas', example: '00:12.345' },
];

export const RANGE_PRESETS: { label: string; min: number; max: number }[] = [
  { label: 'Relámpago · 0,05–1 s', min: 50, max: 1000 },
  { label: 'Cortos · 1–10 s', min: 1000, max: 10000 },
  { label: 'Normales · 3–30 s', min: 3000, max: 30000 },
  { label: 'Largos · 20 s–2 min', min: 20000, max: 120000 },
];

/** ¿Alguien elige el tiempo en este modo? */
export const hasChooser = (s: Settings) => s.mode === 'king' || s.mode === 'turns' || s.mode === 'host';

export const isElimination = (s: Settings) => s.mode === 'elimination';

export function playerById(state: GameState, id: string | null | undefined): Player | undefined {
  return id ? state.players.find((p) => p.id === id) : undefined;
}

export function activePlayers(state: GameState) {
  return state.players.filter((p) => p.eliminated_round === null);
}

export function roundLabel(state: GameState) {
  if (isElimination(state.settings)) return `Ronda ${state.round} · quedan ${activePlayers(state).length}`;
  return `Ronda ${state.round} de ${state.settings.rounds}`;
}

export const isLastRound = (state: GameState) =>
  isElimination(state.settings) ? activePlayers(state).length <= 1 : state.round >= state.settings.rounds;

// ───────── Premios del final ─────────

export interface Award {
  icon: string;
  title: string;
  player: Player;
  detail: string;
}

export function computeAwards(state: GameState): Award[] {
  const hist = state.history ?? [];
  const per = new Map<string, { rel: number[]; best: { rel: number; err: number; target: number } | null }>();
  for (const h of hist) {
    for (const r of h.results) {
      if (r.status !== 'ok' || r.err_ms === null) continue;
      const e = per.get(r.player_id) ?? { rel: [], best: null };
      const rel = r.err_ms / h.target_ms;
      e.rel.push(rel);
      if (!e.best || Math.abs(rel) < Math.abs(e.best.rel)) e.best = { rel, err: r.err_ms, target: h.target_ms };
      per.set(r.player_id, e);
    }
  }
  const awards: Award[] = [];
  const pct = (x: number) => `${(Math.abs(x) * 100).toFixed(1).replace('.', ',')} %`;
  const entries = [...per.entries()]
    .map(([id, v]) => ({ p: state.players.find((p) => p.id === id), ...v }))
    .filter((e): e is typeof e & { p: Player } => !!e.p);

  const best = entries.filter((e) => e.best).sort((a, b) => Math.abs(a.best!.rel) - Math.abs(b.best!.rel))[0];
  if (best)
    awards.push({
      icon: '🎯',
      title: 'La mejor clavada',
      player: best.p,
      detail: `${Math.abs(best.best!.err)} ms de error (${pct(best.best!.rel)})`,
    });

  const many = entries.filter((e) => e.rel.length >= 2);
  const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  const sd = (a: number[]) => {
    const m = mean(a);
    return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
  };
  const regular = [...many].sort((a, b) => sd(a.rel) - sd(b.rel))[0];
  if (regular)
    awards.push({ icon: '🧘', title: 'El más regular', player: regular.p, detail: `siempre cerca de su media` });

  const over = [...many].sort((a, b) => mean(b.rel) - mean(a.rel))[0];
  if (over && mean(over.rel) > 0.02)
    awards.push({ icon: '🐢', title: 'Siempre se pasa', player: over.p, detail: `de media, ${pct(mean(over.rel))} de más` });

  const under = [...many].sort((a, b) => mean(a.rel) - mean(b.rel))[0];
  if (under && mean(under.rel) < -0.02)
    awards.push({ icon: '🐇', title: 'Siempre se queda corto', player: under.p, detail: `de media, ${pct(mean(under.rel))} de menos` });

  return awards;
}

export function resultLabel(r: RoundResult) {
  if (r.status === 'dnf') return 'No paró';
  if (r.status === 'void') return 'Nulo';
  return null;
}
