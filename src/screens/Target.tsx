import { useState } from 'react';
import { api } from '../lib/api';
import { playerById, roundLabel, stars } from '../lib/game';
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
  const game = state.settings.game;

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
      {game === 'reflex' ? (
        <div className="center-block game-intro" data-testid="reflex-intro">
          <div className="big-emoji">⚡</div>
          <h1 className="title center">Reflejos</h1>
          <p className="center">
            La pantalla se pondrá <b className="red-word">roja</b> y, cuando menos te lo esperes,{' '}
            <b className="green-word">verde</b>. ¡Toca en cuanto la veas verde!
          </p>
          <p className="center muted small">Si tocas antes de tiempo: salida en falso.</p>
        </div>
      ) : game === 'auction' ? (
        <div className="center-block game-intro" data-testid="auction-intro">
          <p className="center muted">Se subasta</p>
          <div className="prize" data-testid="prize">
            {stars(state.prize)}
          </div>
          <p className="center">
            {state.prize} {state.prize === 1 ? 'estrella' : 'estrellas'}
          </p>
          <div className="bank-box">
            <span className="muted small">Tu bolsa</span>
            {state.settings.bank_hidden ? (
              <b data-testid="bank-hidden">🤫 Oculta: llévala de cabeza</b>
            ) : (
              <TimeDisplay ms={state.my_bank_left ?? 0} size="md" caption={false} testId="bank-left" />
            )}
          </div>
          <p className="center muted small">
            En el 0, mantén el dedo pulsado. Gana quien suelte el último, pero todos pagan lo que aguantaron.
          </p>
        </div>
      ) : (
        <>
          <p className="center muted">
            {chooser ? `${chooser.emoji} ${chooser.name} ha elegido:` : 'Tienes que contar:'}
          </p>
          <TimeDisplay ms={state.target_ms ?? 0} size="xl" testId="target-time" />
          {state.settings.no_over && <p className="center warn">⚠️ Sin pasarse: si te pasas, quedas detrás</p>}
          {state.settings.clock !== 'hidden' && (
            <p className="center muted small">
              {state.settings.clock === 'fade'
                ? 'Verás el cronómetro correr… y a los 3 segundos desaparecerá.'
                : 'Verás el cronómetro todo el rato: páralo justo a tiempo.'}
            </p>
          )}
        </>
      )}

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
      {game === 'blind' && (
        <p className="center muted small">
          {state.settings.clock === 'hidden'
            ? 'Cuando estéis todos: 3, 2, 1… y la pantalla se apaga. Toca cuando creas que ha pasado el tiempo.'
            : 'Cuando estéis todos: 3, 2, 1… y empieza a correr. Toca para pararlo.'}
        </p>
      )}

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
