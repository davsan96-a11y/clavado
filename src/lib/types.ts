export type Phase = 'lobby' | 'choosing' | 'target' | 'counting' | 'results' | 'final';
export type GameMode = 'classic' | 'king' | 'turns' | 'host' | 'ladder' | 'elimination';
export type StartMode = 'together' | 'solo';
export type Precision = 'seconds' | 'tenths' | 'ms';
export type AttemptStatus = 'pending' | 'ok' | 'dnf' | 'void' | 'early';
export type GameKind = 'blind' | 'reflex' | 'guess' | 'auction';
export interface CustomQuestion {
  q: string;
  a: number;
  u?: string;
}

export interface Settings {
  game: GameKind;
  /** Clavado: cronómetro oculto (clásico), visible o que se oculta a los 3 s (Reto del 10) */
  clock: 'hidden' | 'fade' | 'visible';
  /** Adivina el número: banco de años o preguntas propias */
  source: 'years' | 'custom';
  /** Categorías del banco (vacío = todas) */
  cats: string[];
  /** Adivina el número: escribir la cifra o «A ojo» con la barrita */
  input: 'type' | 'slider';
  /** Subasta: no se ve lo que queda en la bolsa (hay que llevar la cuenta de cabeza) */
  bank_hidden: boolean;
  /** Subasta: bolsa de tiempo de cada jugador */
  bank_ms: number;
  mode: GameMode;
  start: StartMode;
  rounds: number;
  min_ms: number;
  max_ms: number;
  precision: Precision;
  no_over: boolean;
  scoring: 'position' | 'precision';
  bonus: boolean;
  sound: boolean;
  theme: 'neutral' | 'xmas';
}

export interface Player {
  id: string;
  name: string;
  emoji: string;
  is_host: boolean;
  /** null = en juego; n = eliminado en la ronda n; 0 = entró tarde a una eliminación */
  eliminated_round: number | null;
}

export interface RoundResult {
  player_id: string;
  elapsed_ms?: number | null;
  err_ms: number | null;
  answer?: number | null;
  err_num?: number | null;
  status: AttemptStatus;
  rank: number | null;
  points: number;
  clavado: boolean;
  over: boolean;
}

export interface Score {
  player_id: string;
  name: string;
  emoji: string;
  points: number;
  rank: number;
  eliminated_round: number | null;
  played: number;
  clavados: number;
  /** Subasta: tiempo gastado (solo en el final) */
  spent?: number | null;
}

export interface GameState {
  phase: Phase;
  version: number;
  code: string;
  server_now: number;
  is_host: boolean;
  me_id: string;
  settings: Settings;
  round: number;
  total_rounds: number;
  questions_count: number;
  /** Solo el anfitrión, en la sala de espera */
  questions?: CustomQuestion[];
  /** Subasta: lo que me queda de bolsa */
  my_bank_left?: number;
  players: Player[];
  host_pin?: string;
  // choosing
  chooser_id?: string | null;
  choose_deadline?: number | null;
  prev_results?: RoundResult[] | null;
  // target / counting / results
  target_ms?: number;
  chosen_by?: string | null;
  question?: string | null;
  unit?: string | null;
  prize?: number | null;
  /** Adivina el número: la respuesta, solo en resultados */
  answer?: number | null;
  started_at?: number;
  go_at?: number | null;
  deadline?: number | null;
  participant_ids?: string[];
  ready_ids?: string[];
  done_ids?: string[];
  my_attempt?: { ready: boolean; status: AttemptStatus; elapsed_ms: number | null; answer?: number | null } | null;
  // results / final
  round_results?: RoundResult[];
  scores?: Score[];
  history?: {
    round: number;
    target_ms: number;
    question?: string | null;
    answer?: number | null;
    unit?: string | null;
    prize?: number | null;
    results: RoundResult[];
  }[];
}

export interface Session {
  roomCode: string;
  playerId: string;
  secret: string;
}
