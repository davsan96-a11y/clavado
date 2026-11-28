import { useState } from 'react';
import { api } from '../lib/api';
import { playerById, roundLabel } from '../lib/game';
import { unlockAudio } from '../lib/sound';
import { HostBar, HostButton, PlayerChip } from '../components/ui';
import { TimeDisplay } from '../components/TimeDisplay';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

/** "Todos a la vez": se ve el objetivo y cada uno pulsa Listo */
export function Target({ state, session, run }: PhaseProps) {
  const participants = state.participant_ids ?? [];
  const readyIds = state.ready_ids ?? [];
  const playing = participants.includes(state.me_id);
  const iAmReady = !!state.my_attempt?.ready;
  const [busy, setBusy] = useState(false);
  const chooser = playerById(state, state.chosen_by);
  const missing = participants.filter((id) => !readyIds.includes(id));

  const ready = async () => {
    if (busy) return;
    unlockAudio(); // el toque permite que suenen los pitidos
    setBusy(true);
    await run(() => api.ready(session, state.round));
    setBusy(false);
  };

  return (
    <div className={`page target-page ${state.is_host ? 'has-hostbar' : ''}`}>
      <p className="round-label">{roundLabel(state)}</p>
      <p className="center muted">
        {chooser ? `${chooser.emoji} ${chooser.name} ha elegido:` : 'Tienes que contar:'}
      </p>
      <TimeDisplay ms={state.target_ms ?? 0} size="xl" testId="target-time" />
      {state.settings.no_over && <p className="center warn">⚠️ Sin pasarse: si te pasas, quedas detrás</p>}

      {playing ? (
        iAmReady ? (
          <p className="center ready-msg" data-testid="ready-wait">
            ✅ ¡Listo! Esperando a los demás ({readyIds.length} de {participants.length})
          </p>
        ) : (
          <button className="btn btn-primary btn-huge" disabled={busy} onClick={ready}>
            Listo
          </button>
        )
      ) : (
        <p className="center muted">Esta ronda la miras; juegas en la siguiente.</p>
      )}
      <p className="center muted small">
        Cuando estéis todos: 3, 2, 1… y la pantalla se apaga. Toca cuando creas que ha pasado el tiempo.
      </p>

      <div className="chips-row center-chips">
        {participants.map((id) => {
          const p = playerById(state, id);
          return p ? <PlayerChip key={id} p={p} me={state.me_id} state={readyIds.includes(id) ? 'on' : 'off'} /> : null;
        })}
      </div>

      <GameFooter state={state} session={session} run={run} />
      {state.is_host && (
        <HostBar pin={state.host_pin} label={`${readyIds.length}/${participants.length} listos`}>
          <HostButton
            variant={missing.length ? 'primary' : 'ghost'}
            onClick={() => {
              unlockAudio();
              return run(() => api.startNow(session, state.round));
            }}
          >
            {missing.length ? `Empezar ya (faltan ${missing.length})` : 'Empezando…'}
          </HostButton>
        </HostBar>
      )}
    </div>
  );
}
