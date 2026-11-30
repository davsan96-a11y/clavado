import type { GameKind, GameMode, GameState, Player, Precision, RoundResult, Settings } from './types';

export const GAMES: { id: GameKind; input?: Settings['input']; icon: string; name: string; desc: string; howto: string }[] = [
  {
    id: 'blind',
    icon: '⏱️',
    name: '¡Clavado!',
    desc: 'Cuenta el tiempo a ciegas',
    howto: 'Sale un tiempo; en el 0 la pantalla se apaga. Toca cuando creas que ha pasado. Gana quien más se acerque.',
  },
  {
    id: 'reflex',
    icon: '⚡',
    name: 'Reflejos',
    desc: 'Toca en cuanto se ponga verde',
    howto: 'La pantalla está roja y se pone verde cuando menos te lo esperas. Gana el más rápido. Si tocas antes: salida en falso.',
  },
  {
    id: 'guess',
    input: 'type',
    icon: '🔢',
    name: 'Adivina el número',
    desc: 'Años o tus propias preguntas',
    howto: 'Sale una pregunta con respuesta numérica (¿en qué año…?, ¿cuánto cuesta…?). Escribe tu número: gana quien más se acerque.',
  },
  {
    id: 'guess',
    input: 'slider',
    icon: '👁️',
    name: 'A ojo',
    desc: 'Desliza la barrita hasta la cifra',
    howto:
      'Sale una pregunta de cifras (¿cuántas toneladas de…?). Arrastra hacia arriba para ir a miles, millones… y hacia abajo para números pequeños. Gana quien más se acerque.',
  },
  {
    id: 'auction',
    icon: '💰',
    name: 'Subasta de segundos',
    desc: 'Aguanta pulsando… y paga',
    howto: 'Cada uno tiene una bolsa de segundos. En cada ronda se subasta un premio: mantén el dedo pulsado; gana quien suelte el último, pero todos pagan el tiempo que aguantaron.',
  },
];

export const gameInfo = (g: GameKind, input?: Settings['input']) =>
  GAMES.find((x) => x.id === g && (!x.input || x.input === (input ?? 'type'))) ?? GAMES[0];

/** Modos que tienen sentido en cada juego */
export function modesFor(g: GameKind): GameMode[] {
  if (g === 'blind') return ['classic', 'king', 'turns', 'host', 'ladder', 'elimination'];
  if (g === 'auction') return ['classic'];
  return ['classic', 'elimination'];
}

/** Modo efectivo (el servidor ignora los que no aplican al juego) */
export const effectiveMode = (s: Settings): GameMode => (modesFor(s.game).includes(s.mode) ? s.mode : 'classic');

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
export const hasChooser = (s: Settings) =>
  s.game === 'blind' && (s.mode === 'king' || s.mode === 'turns' || s.mode === 'host');

export const isElimination = (s: Settings) => effectiveMode(s) === 'elimination';

export function playerById(state: GameState, id: string | null | undefined): Player | undefined {
  return id ? state.players.find((p) => p.id === id) : undefined;
}

export function activePlayers(state: GameState) {
  return state.players.filter((p) => p.eliminated_round === null);
}

export function roundLabel(state: GameState) {
  if (isElimination(state.settings)) return `Ronda ${state.round} · quedan ${activePlayers(state).length}`;
  return `Ronda ${state.round} de ${state.total_rounds}`;
}

export const isLastRound = (state: GameState) =>
  isElimination(state.settings) ? activePlayers(state).length <= 1 : state.round >= state.total_rounds;

/** Número con formato español: 3.49 → "3,49"; 1969 → "1969"; 12000 → "12.000" */
export function fmtNum(n: number | null | undefined, isYear = false) {
  if (n === null || n === undefined) return '—';
  const v = Number(n);
  if (isYear) return String(v);
  return v.toLocaleString('es-ES', { maximumFractionDigits: 3 });
}

/** Diferencia con signo: +3, −0,5 */
export function fmtDiff(n: number | null | undefined, isYear = false) {
  if (n === null || n === undefined) return '';
  const v = Number(n);
  const sign = v > 0 ? '+' : v < 0 ? '−' : '±';
  return `${sign}${fmtNum(Math.abs(v), isYear)}`;
}

/** Puntos de la subasta como estrellas */
export const stars = (n: number | null | undefined) => '⭐'.repeat(Math.max(0, n ?? 0));

// ───────── Premios del final ─────────

export interface Award {
  icon: string;
  title: string;
  player: Player;
  detail: string;
}

export function computeAwards(state: GameState): Award[] {
  const g = state.settings.game;
  if (g === 'reflex') return reflexAwards(state);
  if (g === 'auction') return auctionAwards(state);
  if (g === 'guess') return guessAwards(state);
  return blindAwards(state);
}

function byPlayer(state: GameState) {
  const m = new Map<string, { p: Player; rs: (RoundResult & { round: number })[] }>();
  for (const h of state.history ?? []) {
    for (const r of h.results) {
      const p = state.players.find((x) => x.id === r.player_id);
      if (!p) continue;
      const e = m.get(p.id) ?? { p, rs: [] };
      e.rs.push({ ...r, round: h.round });
      m.set(p.id, e);
    }
  }
  return [...m.values()];
}

function reflexAwards(state: GameState): Award[] {
  const out: Award[] = [];
  const all = byPlayer(state);
  const best = all
    .flatMap((e) => e.rs.filter((r) => r.status === 'ok').map((r) => ({ p: e.p, ms: r.elapsed_ms ?? 0 })))
    .sort((a, b) => a.ms - b.ms)[0];
  if (best) out.push({ icon: '⚡', title: 'El rayo', player: best.p, detail: `${best.ms} ms en una ronda` });
  const avg = all
    .map((e) => {
      const ok = e.rs.filter((r) => r.status === 'ok');
      return { p: e.p, n: ok.length, avg: ok.reduce((s, r) => s + (r.elapsed_ms ?? 0), 0) / (ok.length || 1) };
    })
    .filter((x) => x.n >= 2)
    .sort((a, b) => a.avg - b.avg)[0];
  if (avg) out.push({ icon: '🏎️', title: 'El más rápido de media', player: avg.p, detail: `${Math.round(avg.avg)} ms` });
  const early = all
    .map((e) => ({ p: e.p, n: e.rs.filter((r) => r.status === 'early').length }))
    .sort((a, b) => b.n - a.n)[0];
  if (early && early.n > 0)
    out.push({ icon: '🚫', title: 'El impaciente', player: early.p, detail: `${early.n} ${early.n === 1 ? 'salida' : 'salidas'} en falso` });
  return out;
}

function guessAwards(state: GameState): Award[] {
  const out: Award[] = [];
  const all = byPlayer(state);
  const exact = all.map((e) => ({ p: e.p, n: e.rs.filter((r) => r.clavado).length })).sort((a, b) => b.n - a.n)[0];
  if (exact && exact.n > 0)
    out.push({ icon: '🎯', title: 'Más respuestas exactas', player: exact.p, detail: `${exact.n} ${exact.n === 1 ? 'clavada' : 'clavadas'}` });
  const wins = all
    .map((e) => ({ p: e.p, n: e.rs.filter((r) => r.rank === 1 && r.status === 'ok').length }))
    .sort((a, b) => b.n - a.n)[0];
  if (wins && wins.n > 0)
    out.push({ icon: '🧠', title: 'El sabelotodo', player: wins.p, detail: `ganó ${wins.n} ${wins.n === 1 ? 'ronda' : 'rondas'}` });
  return out;
}

function auctionAwards(state: GameState): Award[] {
  const out: Award[] = [];
  const all = byPlayer(state).map((e) => ({
    p: e.p,
    spent: e.rs.filter((r) => r.status === 'ok').reduce((s, r) => s + (r.elapsed_ms ?? 0), 0),
    cheapWin: e.rs
      .filter((r) => r.rank === 1)
      .map((r) => r.elapsed_ms ?? 0)
      .sort((a, b) => a - b)[0],
  }));
  const big = [...all].sort((a, b) => b.spent - a.spent)[0];
  if (big && big.spent > 0)
    out.push({ icon: '💸', title: 'El derrochador', player: big.p, detail: `gastó ${(big.spent / 1000).toFixed(1).replace('.', ',')} s` });
  const cold = all.filter((x) => x.cheapWin !== undefined).sort((a, b) => a.cheapWin! - b.cheapWin!)[0];
  if (cold)
    out.push({
      icon: '🧊',
      title: 'Sangre fría',
      player: cold.p,
      detail: `ganó un premio aguantando solo ${(cold.cheapWin! / 1000).toFixed(1).replace('.', ',')} s`,
    });
  const saver = [...all].sort((a, b) => a.spent - b.spent)[0];
  if (saver && saver !== big)
    out.push({ icon: '🐷', title: 'El ahorrador', player: saver.p, detail: `solo gastó ${(saver.spent / 1000).toFixed(1).replace('.', ',')} s` });
  return out;
}

function blindAwards(state: GameState): Award[] {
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

export function resultLabel(r: RoundResult, game: GameKind = 'blind') {
  if (r.status === 'early') return 'Salida en falso';
  if (r.status === 'dnf') return game === 'guess' ? 'No contestó' : game === 'reflex' ? 'No tocó' : 'No paró';
  if (r.status === 'void') return 'Nulo';
  return null;
}
