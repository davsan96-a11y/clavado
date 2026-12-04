import type { ReactNode } from 'react';
import { api } from '../lib/api';
import { fmtDiff, fmtNum, isElimination, isLastRound, playerById, resultLabel, roundLabel, stars } from '../lib/game';
import { formatErr, formatTime } from '../lib/time';
import type { GameKind, GameState, RoundResult, Score } from '../lib/types';
import { HostBar, HostButton, joinNames } from '../components/ui';
import { TimeDisplay } from '../components/TimeDisplay';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

const isYearQ = (q?: string | null) => /^¿En qué año/.test(q ?? '');

/** Lo que se enseña de un resultado según el juego: valor principal y diferencia */
function valueOf(state: GameState, r: RoundResult): { main: string; diff: string } {
  const g = state.settings.game;
  if (g === 'reflex') return { main: `${r.elapsed_ms} ms`, diff: '' };
  if (g === 'guess') {
    const y = isYearQ(state.question);
    return {
      main: `${fmtNum(r.answer, y)}${state.unit ? ` ${state.unit}` : ''}`,
      diff: fmtDiff(r.err_num, y),
    };
  }
  return { main: formatTime(r.elapsed_ms ?? 0), diff: formatErr(r.err_ms ?? 0) };
}

export function Results({ state, session, run }: PhaseProps) {
  const g = state.settings.game;
  const results = state.round_results ?? [];
  const mine = results.find((r) => r.player_id === state.me_id);
  const anyOk = results.some((r) => r.status === 'ok');
  const podium = g === 'auction' || !anyOk ? [] : results.filter((r) => r.status === 'ok').slice(0, 3);
  const rest = g === 'auction' ? [] : results.filter((r) => !podium.includes(r));
  const elim = isElimination(state.settings);
  const outNow = state.players.filter((p) => p.eliminated_round === state.round);
  const last = isLastRound(state);

  return (
    <div className={`page ${state.is_host ? 'has-hostbar' : ''}`}>
      <p className="round-label">{roundLabel(state)}</p>
      <RoundHeader state={state} />

      {mine && <MyResult state={state} r={mine} />}

      {g === 'auction' && <AuctionWinner state={state} />}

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

      <details className="card standings" open={state.round >= 2 || g === 'auction'}>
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

function RoundHeader({ state }: { state: GameState }) {
  const g = state.settings.game;
  if (g === 'reflex') return <p className="center title-sm">⚡ ¿Quién ha sido el más rápido?</p>;
  if (g === 'auction')
    return (
      <p className="center">
        Se subastaba <span className="prize-inline">{stars(state.prize)}</span>
      </p>
    );
  if (g === 'guess') {
    const y = isYearQ(state.question);
    return (
      <div className="card question-card center">
        <p className="question-text small-q">{state.question}</p>
        <span className="muted small">Respuesta</span>
        <b className="answer-big" data-testid="answer">
          {fmtNum(state.answer, y)}
          {state.unit ? ` ${state.unit}` : ''}
        </b>
      </div>
    );
  }
  return (
    <div className="center">
      <span className="muted small">Había que contar</span>
      <TimeDisplay ms={state.target_ms ?? 0} size="md" caption={false} />
    </div>
  );
}

function MyResult({ state, r }: { state: GameState; r: RoundResult }) {
  const g: GameKind = state.settings.game;
  const label = resultLabel(r, g);
  let body: ReactNode;
  if (label) {
    body = <b className="my-result-label">{label}</b>;
  } else if (g === 'auction') {
    body = (
      <>
        <TimeDisplay ms={r.elapsed_ms ?? 0} size="lg" testId="my-time" caption={false} />
        <span className="muted">
          {r.rank === 1 ? '¡Te llevas el premio!' : (r.elapsed_ms ?? 0) > 0 ? 'Pagado… sin premio' : 'No pujaste'}
        </span>
        {state.settings.bank_hidden ? (
          <span className="muted small">🤫 Lo que te queda, de cabeza</span>
        ) : (
          <span className="muted small">
            Te quedan <b className="mono">{formatTime(state.my_bank_left ?? 0)}</b> en la bolsa
          </span>
        )}
      </>
    );
  } else if (g === 'reflex') {
    body = (
      <b className="answer-big" data-testid="my-time">
        {r.elapsed_ms} ms
      </b>
    );
  } else if (g === 'guess') {
    const v = valueOf(state, r);
    body = (
      <>
        <b className="answer-big" data-testid="my-time">
          {v.main}
        </b>
        <span className={`err ${(r.err_num ?? 0) > 0 ? 'err-over' : 'err-under'}`} data-testid="my-err">
          {Number(r.err_num) === 0 ? '¡exacto!' : `${v.diff} ${(r.err_num ?? 0) > 0 ? 'te has pasado' : 'te has quedado corto'}`}
        </span>
      </>
    );
  } else {
    body = (
      <>
        <TimeDisplay ms={r.elapsed_ms ?? 0} size="lg" testId="my-time" caption={false} />
        <span className={`err ${(r.err_ms ?? 0) > 0 ? 'err-over' : 'err-under'}`} data-testid="my-err">
          {formatErr(r.err_ms ?? 0)}{' '}
          {(r.err_ms ?? 0) > 0 ? 'te has pasado' : (r.err_ms ?? 0) < 0 ? 'te has quedado corto' : '¡exacto!'}
        </span>
      </>
    );
  }
  return (
    <div className={`card my-result ${r.clavado ? 'is-clavado' : ''}`} data-testid="my-result">
      <span className="label">{g === 'reflex' ? 'Tu reacción' : g === 'guess' ? 'Tu respuesta' : g === 'auction' ? 'Tu puja' : 'Tu tiempo'}</span>
      {body}
      {r.clavado && <span className="clavado-badge">¡CLAVADO!</span>}
      {g !== 'auction' && (
        <span className="my-result-pts">
          {label ? '' : `${r.rank}º · `}+{r.points} {r.points === 1 ? 'punto' : 'puntos'}
        </span>
      )}
    </div>
  );
}

function AuctionWinner({ state }: { state: GameState }) {
  const win = (state.round_results ?? []).find((r) => r.rank === 1);
  const p = playerById(state, win?.player_id);
  return (
    <div className="card center auction-winner" data-testid="auction-winner">
      {p ? (
        <>
          <span className="big-emoji">{p.emoji}</span>
          <b className="title-sm">
            {p.name} se lleva {stars(win?.points)}
          </b>
          <span className="muted small">Nadie sabe cuánto ha pagado… hasta el final.</span>
        </>
      ) : (
        <>
          <span className="big-emoji">🤝</span>
          <b className="title-sm">Nadie se lleva el premio</b>
          <span className="muted small">Empate arriba o nadie pujó.</span>
        </>
      )}
    </div>
  );
}

function PodiumCol({ state, r, place }: { state: GameState; r: RoundResult; place: string }) {
  const p = playerById(state, r.player_id);
  const v = valueOf(state, r);
  return (
    <div className={`podium-col ${place} ${r.player_id === state.me_id ? 'is-me' : ''}`}>
      <span className="podium-emoji">{p?.emoji}</span>
      <b className="podium-name">{p?.name}</b>
      <span className="podium-time">{v.main}</span>
      {v.diff && <span className="small muted">{v.diff}</span>}
      {r.clavado && <span className="clavado-mini">¡CLAVADO!</span>}
      <div className="podium-block">{r.rank}</div>
    </div>
  );
}

function ResultRow({ state, r }: { state: GameState; r: RoundResult }) {
  const p = playerById(state, r.player_id);
  const label = resultLabel(r, state.settings.game);
  const v = valueOf(state, r);
  return (
    <div className={`rank-row ${r.player_id === state.me_id ? 'is-me' : ''}`}>
      <span className="rank-pos">{label ? '—' : `${r.rank}º`}</span>
      <span className="rank-emoji">{p?.emoji}</span>
      <span className="rank-name">{p?.name}</span>
      <span className="rank-val">
        {label ?? (
          <>
            {v.main} {v.diff && <span className="muted small">{v.diff}</span>}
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
  const auction = state.settings.game === 'auction';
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
            {auction && s.spent != null && <span className="muted small"> · gastó {formatTime(s.spent)}</span>}
          </span>
          <span className="rank-pts">
            {auction ? `${s.points} ⭐` : `${s.points} ${s.points === 1 ? 'pt' : 'pts'}`}
          </span>
        </div>
      ))}
    </div>
  );
}
