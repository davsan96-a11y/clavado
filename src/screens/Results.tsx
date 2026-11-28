import { api } from '../lib/api';
import { isElimination, isLastRound, playerById, resultLabel, roundLabel } from '../lib/game';
import { formatErr, formatTime } from '../lib/time';
import type { GameState, RoundResult, Score } from '../lib/types';
import { HostBar, HostButton, joinNames } from '../components/ui';
import { TimeDisplay } from '../components/TimeDisplay';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

export function Results({ state, session, run }: PhaseProps) {
  const results = state.round_results ?? [];
  const target = state.target_ms ?? 0;
  const mine = results.find((r) => r.player_id === state.me_id);
  const anyOk = results.some((r) => r.status === 'ok');
  const podium = anyOk ? results.filter((r) => r.status === 'ok').slice(0, 3) : [];
  const rest = results.filter((r) => !podium.includes(r));
  const elim = isElimination(state.settings);
  const outNow = state.players.filter((p) => p.eliminated_round === state.round);
  const last = isLastRound(state);

  return (
    <div className={`page ${state.is_host ? 'has-hostbar' : ''}`}>
      <p className="round-label">{roundLabel(state)}</p>
      <div className="center">
        <span className="muted small">Había que contar</span>
        <TimeDisplay ms={target} size="md" caption={false} />
      </div>

      {mine && <MyResult r={mine} />}

      {podium.length > 0 && (
        <div className="podium" data-testid="round-podium">
          {[podium[1], podium[0], podium[2]].map((r, i) =>
            r ? (
              <PodiumCol key={r.player_id} state={state} r={r} place={['p2', 'p1', 'p3'][i]} />
            ) : (
              <div key={i} className="podium-col" />
            ),
          )}
        </div>
      )}

      {rest.length > 0 && (
        <div className="card rank-list" data-testid="round-rest">
          {rest.map((r) => (
            <ResultRow key={r.player_id} state={state} r={r} />
          ))}
        </div>
      )}

      {elim && outNow.length > 0 && (
        <p className="center elim-msg" data-testid="eliminated">
          💥 {joinNames(outNow.map((p) => `${p.emoji} ${p.name}`))} {outNow.length > 1 ? 'quedan eliminados' : 'queda eliminado'}
        </p>
      )}

      <details className="card standings" open={state.round >= 2}>
        <summary>Clasificación</summary>
        <Standings state={state} scores={state.scores ?? []} />
      </details>

      <GameFooter state={state} session={session} run={run} />
      {state.is_host ? (
        <HostBar pin={state.host_pin}>
          <HostButton onClick={() => run(() => api.nextRound(session, state.round))}>
            {last ? 'Ver resultados finales' : 'Siguiente ronda'}
          </HostButton>
        </HostBar>
      ) : (
        <p className="center muted waiting-dots">
          {last ? 'Esperando los resultados finales' : 'Esperando al anfitrión'}
        </p>
      )}
    </div>
  );
}

function MyResult({ r }: { r: RoundResult }) {
  const label = resultLabel(r);
  return (
    <div className={`card my-result ${r.clavado ? 'is-clavado' : ''}`} data-testid="my-result">
      <span className="label">Tu tiempo</span>
      {label ? (
        <b className="my-result-label">{label}</b>
      ) : (
        <>
          <TimeDisplay ms={r.elapsed_ms ?? 0} size="lg" testId="my-time" caption={false} />
          <span className={`err ${(r.err_ms ?? 0) > 0 ? 'err-over' : 'err-under'}`} data-testid="my-err">
            {formatErr(r.err_ms ?? 0)} {(r.err_ms ?? 0) > 0 ? 'te has pasado' : (r.err_ms ?? 0) < 0 ? 'te has quedado corto' : '¡exacto!'}
          </span>
        </>
      )}
      {r.clavado && <span className="clavado-badge">¡CLAVADO!</span>}
      <span className="my-result-pts">
        {label ? '' : `${r.rank}º · `}+{r.points} {r.points === 1 ? 'punto' : 'puntos'}
      </span>
    </div>
  );
}

function PodiumCol({ state, r, place }: { state: GameState; r: RoundResult; place: string }) {
  const p = playerById(state, r.player_id);
  return (
    <div className={`podium-col ${place} ${r.player_id === state.me_id ? 'is-me' : ''}`}>
      <span className="podium-emoji">{p?.emoji}</span>
      <b className="podium-name">{p?.name}</b>
      <span className="podium-time">{formatTime(r.elapsed_ms ?? 0)}</span>
      <span className="small muted">{formatErr(r.err_ms ?? 0)}</span>
      {r.clavado && <span className="clavado-mini">¡CLAVADO!</span>}
      <div className="podium-block">{r.rank}</div>
    </div>
  );
}

function ResultRow({ state, r }: { state: GameState; r: RoundResult }) {
  const p = playerById(state, r.player_id);
  const label = resultLabel(r);
  return (
    <div className={`rank-row ${r.player_id === state.me_id ? 'is-me' : ''}`}>
      <span className="rank-pos">{label ? '—' : `${r.rank}º`}</span>
      <span className="rank-emoji">{p?.emoji}</span>
      <span className="rank-name">{p?.name}</span>
      <span className="rank-val">
        {label ?? (
          <>
            {formatTime(r.elapsed_ms ?? 0)} <span className="muted small">{formatErr(r.err_ms ?? 0)}</span>
            {r.over && <span className="tag tag-warn">se pasó</span>}
          </>
        )}
      </span>
      <span className="rank-pts">+{r.points}</span>
    </div>
  );
}

export function Standings({ state, scores }: { state: GameState; scores: Score[] }) {
  const elim = isElimination(state.settings);
  return (
    <div className="rank-list" data-testid="standings">
      {scores.map((s) => (
        <div key={s.player_id} className={`rank-row ${s.player_id === state.me_id ? 'is-me' : ''}`}>
          <span className="rank-pos">{s.rank}º</span>
          <span className="rank-emoji">{s.emoji}</span>
          <span className="rank-name">
            {s.name}
            {elim && s.eliminated_round !== null && (
              <span className="tag tag-out">{s.eliminated_round === 0 ? 'mirando' : `fuera en la ${s.eliminated_round}ª`}</span>
            )}
          </span>
          <span className="rank-pts">
            {s.points} {s.points === 1 ? 'pt' : 'pts'}
          </span>
        </div>
      ))}
    </div>
  );
}
