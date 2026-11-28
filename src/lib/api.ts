import { createClient } from '@supabase/supabase-js';
import type { CustomQuestion, GameState, Session, Settings } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

// Valores públicos; expuestos para poder probar el servidor desde los tests E2E
(window as unknown as { __clv: unknown }).__clv = { url, key };

export const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { params: { eventsPerSecond: 10 } },
});

/** Error con mensaje legible para el usuario. `kind` distingue fallos de sesión y de red. */
export class ApiError extends Error {
  kind: 'auth' | 'no_room' | 'network' | 'game';
  constructor(message: string, kind: ApiError['kind']) {
    super(message);
    this.kind = kind;
  }
}

/** Señal que aborta la petición pasado un tiempo: en móvil una petición colgada bloquearía la sincronización */
function timeout(ms: number): AbortSignal {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

const NET_MSG = 'Sin conexión. Vuelve a intentarlo en un momento.';

// Acciones que NO se reintentan solas: repetirlas tras un fallo de red podría duplicar la sala o
// dejar el nombre "cogido" por el primer intento. Todas las demás son idempotentes en el servidor.
const NO_RETRY = new Set(['clv_create_room', 'clv_join_room']);

async function rpc<T>(fn: string, args: Record<string, unknown>, ms = 12000): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rpcOnce<T>(fn, args, ms);
    } catch (e) {
      if (!(e instanceof ApiError) || e.kind !== 'network' || attempt >= 1 || NO_RETRY.has(fn)) throw e;
      await new Promise((r) => setTimeout(r, 800));
    }
  }
}

async function rpcOnce<T>(fn: string, args: Record<string, unknown>, ms: number): Promise<T> {
  let res;
  try {
    res = await supabase.rpc(fn, args).abortSignal(timeout(ms));
  } catch {
    throw new ApiError(NET_MSG, 'network');
  }
  const { data, error } = res;
  if (error) {
    const hint = (error as { hint?: string }).hint;
    if (hint === 'clv_auth') throw new ApiError(error.message, 'auth');
    if (hint === 'clv_no_room') throw new ApiError(error.message, 'no_room');
    if (!error.code || /fetch|network|Failed|abort/i.test(error.message)) {
      throw new ApiError(NET_MSG, 'network');
    }
    throw new ApiError(error.message, 'game');
  }
  return data as T;
}

/** Las funciones con PIN devuelven {error} en vez de lanzar, para que el contador de fallos persista */
async function pinRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const data = await rpc<T & { error?: string }>(fn, args);
  if (data && typeof data === 'object' && 'error' in data && data.error) throw new ApiError(data.error, 'game');
  return data;
}

const who = (s: Session) => ({ p_code: s.roomCode, p_player_id: s.playerId, p_secret: s.secret });

type Ids = { code: string; player_id: string; secret: string };

export const api = {
  createRoom: (name: string, emoji: string) =>
    rpc<Ids & { host_pin: string }>('clv_create_room', { p_name: name, p_emoji: emoji }),
  joinRoom: (code: string, name: string, emoji: string) =>
    rpc<Ids>('clv_join_room', { p_code: code, p_name: name, p_emoji: emoji }),
  recoverHost: (code: string, pin: string) => pinRpc<Ids>('clv_recover_host', { p_code: code, p_pin: pin }),
  recoverPlayer: (code: string, pin: string, name: string) =>
    pinRpc<Ids>('clv_recover_player', { p_code: code, p_pin: pin, p_name: name }),
  reclaimHost: (s: Session, pin: string) =>
    pinRpc('clv_reclaim_host', { p_code: s.roomCode, p_pin: pin, p_player_id: s.playerId, p_secret: s.secret }),
  getState: (s: Session) => rpc<GameState>('clv_get_state', who(s), 8000),
  now: () => rpc<number>('clv_now', {}, 4000),
  updateSettings: (s: Session, settings: Partial<Settings>) =>
    rpc('clv_update_settings', { ...who(s), p_settings: settings }),
  setQuestions: (s: Session, questions: CustomQuestion[]) =>
    rpc('clv_set_questions', { ...who(s), p_questions: questions }),
  start: (s: Session) => rpc('clv_start', who(s)),
  answer: (s: Session, round: number, value: number) =>
    rpc('clv_answer', { ...who(s), p_round: round, p_answer: value }),
  // p_round en todas: si la ronda ya no es la actual (doble toque, dos anfitriones), no hace nada
  chooseTime: (s: Session, round: number, ms: number) =>
    rpc('clv_choose_time', { ...who(s), p_round: round, p_target_ms: ms }),
  ready: (s: Session, round: number) => rpc('clv_ready', { ...who(s), p_round: round }),
  startNow: (s: Session, round: number) => rpc('clv_start_now', { ...who(s), p_round: round }),
  submit: (s: Session, round: number, elapsed: number | null, status: 'ok' | 'void' | 'early') =>
    rpc('clv_submit', { ...who(s), p_round: round, p_elapsed_ms: elapsed, p_status: status }),
  tick: (s: Session, round: number) => rpc('clv_tick', { ...who(s), p_round: round }),
  closeRound: (s: Session, round: number) => rpc('clv_close_round', { ...who(s), p_round: round }),
  nextRound: (s: Session, round: number) => rpc('clv_next_round', { ...who(s), p_round: round }),
  finishEarly: (s: Session) => rpc('clv_finish_early', who(s)),
  restart: (s: Session) => rpc('clv_restart', who(s)),
  kick: (s: Session, target: string) => rpc('clv_kick_player', { ...who(s), p_target: target }),
};

export async function fetchSignalVersion(code: string): Promise<number | null> {
  // Sin reintentos (el propio sondeo ya reintenta cada 3 s) y con tiempo máximo
  const { data, error } = await supabase
    .from('clv_room_signal')
    .select('version')
    .eq('code', code)
    .retry(false)
    .abortSignal(timeout(4000))
    .maybeSingle();
  if (error) throw new ApiError(NET_MSG, 'network');
  return data ? Number(data.version) : null;
}
