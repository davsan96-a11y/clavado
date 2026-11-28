export type Phase = 'lobby' | 'choosing' | 'target' | 'counting' | 'results' | 'final';
export type GameMode = 'classic' | 'king' | 'turns' | 'host' | 'ladder' | 'elimination';
export type StartMode = 'together' | 'solo';
export type Precision = 'seconds' | 'tenths' | 'ms';
export type AttemptStatus = 'pending' | 'ok' | 'dnf' | 'void';

export interface Settings {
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
  elapsed_ms: number | null;
  err_ms: number | null;
  status: AttemptStatus;
  rank: number;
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
  players: Player[];
  host_pin?: string;
  // choosing
  chooser_id?: string | null;
  choose_deadline?: number | null;
  prev_results?: RoundResult[] | null;
  // target / counting / results
  target_ms?: number;
  chosen_by?: string | null;
  started_at?: number;
  go_at?: number | null;
  deadline?: number | null;
  participant_ids?: string[];
  ready_ids?: string[];
  done_ids?: string[];
  my_attempt?: { ready: boolean; status: AttemptStatus; elapsed_ms: number | null } | null;
  // results / final
  round_results?: RoundResult[];
  scores?: Score[];
  history?: { round: number; target_ms: number; results: RoundResult[] }[];
}

export interface Session {
  roomCode: string;
  playerId: string;
  secret: string;
}
