import { api } from '../lib/api';
import { computeAwards, isElimination, playerById } from '../lib/game';
import { formatErr, formatTime } from '../lib/time';
import { HostBar, HostButton, Logo, useUi } from '../components/ui';
import { GameFooter } from '../components/GameFooter';
import { Standings } from './Results';
import type { PhaseProps } from './Game';

export function Final({ state, session, run }: PhaseProps) {
  const { confirm } = useUi();
  const scores = state.scores ?? [];
  const podium = scores.slice(0, 3);
  const order = [podium[1], podium[0], podium[2]];
  const places = ['p2', 'p1', 'p3'];
  const me = scores.find((s) => s.player_id === state.me_id);
  const awards = computeAwards(state);
  const history = state.history ?? [];
  const elim = isElimination(state.settings);

  const again = async () => {
    if (
      await confirm({
        title: '¿Jugar otra vez?',
        body: 'Se borran los tiempos y los puntos. Los jugadores se quedan en la sala y se pueden cambiar las opciones.',
        ok: 'Jugar otra vez',
      })
    )
      await run(() => api.restart(session));
  };

  return (
    <div className={`page ${state.is_host ? 'has-hostbar' : ''}`}>
      <Logo small />
      <h1 className="title center">{elim ? '¡Último en pie!' : '¡Resultados finales!'}</h1>

      {scores.length > 0 && (
        <div className="podium" data-testid="final-podium">
          {order.map((s, i) =>
            s ? (
              <div key={s.player_id} className={`podium-col ${places[i]} ${s.player_id === state.me_id ? 'is-me' : ''}`}>
                <span className="podium-emoji">{s.emoji}</span>
                <b className="podium-name">{s.name}</b>
                <span className="small muted">
                  {s.points} pts{s.clavados ? ` · ${s.clavados}🎯` : ''}
                </span>
                <div className="podium-block">{s.rank}</div>
              </div>
            ) : (
              <div key={i} className="podium-col" />
            ),
          )}
        </div>
      )}

      {me && (
        <p className="center text" data-testid="my-final">
          Tú: <b className="accent">{me.rank}º</b> con <b className="accent">{me.points}</b>{' '}
          {me.points === 1 ? 'punto' : 'puntos'}
        </p>
      )}

      {awards.length > 0 && (
        <div className="awards" data-testid="awards">
          {awards.map((a) => (
            <div key={a.title} className="award">
              <span className="award-icon">{a.icon}</span>
              <span className="award-text">
                <span className="small muted">{a.title}</span>
                <b>
                  {a.player.emoji} {a.player.name}
                </b>
                <span className="small muted">{a.detail}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <span className="label">Clasificación</span>
        <Standings state={state} scores={scores} />
      </div>

      {history.length > 0 && (
        <details className="card">
          <summary>Ronda a ronda</summary>
          <ol className="history">
            {history.map((h) => {
              const win = h.results.find((r) => r.status === 'ok');
              const p = playerById(state, win?.player_id);
              return (
                <li key={h.round}>
                  <span className="mono">{formatTime(h.target_ms)}</span>
                  <span>
                    {p && win ? (
                      <>
                        {p.emoji} {p.name} <span className="muted small">{formatErr(win.err_ms ?? 0)}</span>
                        {win.clavado && ' 🎯'}
                      </>
                    ) : (
                      <span className="muted">nadie paró</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </details>
      )}

      <GameFooter state={state} session={session} run={run} />
      {state.is_host ? (
        <HostBar pin={state.host_pin}>
          <HostButton onClick={again}>Jugar otra vez</HostButton>
        </HostBar>
      ) : (
        <p className="center muted">El anfitrión puede empezar otra partida.</p>
      )}
    </div>
  );
}
