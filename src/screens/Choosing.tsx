import { useState } from 'react';
import { api } from '../lib/api';
import { serverNow } from '../lib/clock';
import { playerById, roundLabel } from '../lib/game';
import { HostBar, useSecondsLeft } from '../components/ui';
import { TimePicker } from '../components/TimePicker';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

export function Choosing({ state, session, run }: PhaseProps) {
  const s = state.settings;
  const chooser = playerById(state, state.chooser_id);
  const mine = state.chooser_id === state.me_id;
  const [override, setOverride] = useState(false);
  const canPick = mine || (state.is_host && override);
  const left = useSecondsLeft(state.choose_deadline, serverNow);
  const [value, setValue] = useState(() => Math.min(s.max_ms, Math.max(s.min_ms, 10000)));
  const [busy, setBusy] = useState(false);

  const choose = async () => {
    if (busy) return;
    setBusy(true);
    await run(() => api.chooseTime(session, state.round, value));
    setBusy(false);
  };

  const why =
    s.mode === 'king' ? 'ganó la ronda anterior' : s.mode === 'turns' ? 'le toca elegir' : 'es el anfitrión';

  return (
    <div className={`page ${state.is_host && !canPick ? 'has-hostbar' : ''}`}>
      <p className="round-label">{roundLabel(state)}</p>
      {canPick ? (
        <>
          <h1 className="title center">{mine ? '👑 ¡Eliges tú el tiempo!' : `Eliges por ${chooser?.name ?? 'el jugador'}`}</h1>
          <p className="center muted">
            Quedan <b data-testid="choose-left">{left}</b> s; si no, saldrá uno al azar.
          </p>
          <div className="card">
            <TimePicker value={value} onChange={setValue} min={s.min_ms} max={s.max_ms} />
          </div>
          <button className="btn btn-primary" disabled={busy} onClick={choose}>
            Elegir este tiempo
          </button>
          {!mine && (
            <button className="link muted-link" onClick={() => setOverride(false)}>
              Mejor que elija {chooser?.name}
            </button>
          )}
        </>
      ) : (
        <div className="center-block">
          <div className="big-emoji pulse">{chooser?.emoji ?? '⏱️'}</div>
          <h1 className="title center">
            {chooser?.name ?? 'Alguien'} está eligiendo el tiempo…
          </h1>
          <p className="center muted">
            {chooser?.name} {why}. Quedan {left} s.
          </p>
        </div>
      )}

      <GameFooter state={state} session={session} run={run} />
      {state.is_host && !canPick && (
        <HostBar pin={state.host_pin}>
          <button className="btn btn-ghost" onClick={() => setOverride(true)}>
            Elegir yo el tiempo
          </button>
        </HostBar>
      )}
    </div>
  );
}
