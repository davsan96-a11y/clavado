import { useCallback, useRef, useState } from 'react';
import { roundLabel } from '../lib/game';
import { vibrate } from '../lib/sound';
import { loadSoloStart, saveSoloStart } from '../lib/session';
import { DoneScreen, GrayScreen, debugMark, eventTime, useSubmit } from '../components/Blind';
import { TimeDisplay } from '../components/TimeDisplay';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

type View = 'ready' | 'gray' | 'done' | 'void';

/** "Cada uno a su ritmo": toca para empezar (pantalla gris) y toca para parar */
export function SoloCounting({ state, session, run, refresh }: PhaseProps) {
  const target = state.target_ms ?? 0;
  const playing = (state.participant_ids ?? []).includes(state.me_id);
  const status = state.my_attempt?.status;
  // Si recargó a mitad de cuenta, sigue contando desde su inicio guardado
  const [stored] = useState(() => (status === 'pending' ? loadSoloStart(session.roomCode, state.round) : null));
  const zero = useRef(stored !== null ? performance.now() - (Date.now() - stored) : 0);
  const initial: View = !playing
    ? 'done'
    : status && status !== 'pending'
      ? status === 'void'
        ? 'void'
        : 'done'
      : stored !== null
        ? 'gray'
        : 'ready';
  const [view, setView] = useState<View>(initial);
  const submit = useSubmit(state, session, refresh);
  const sound = state.settings.sound;

  const start = (t: number) => {
    zero.current = t;
    saveSoloStart(session.roomCode, state.round, Date.now() - (performance.now() - t));
    debugMark({ zeroPerf: t, zeroEpoch: performance.timeOrigin + t });
    if (sound) vibrate(40);
    setView('gray');
  };

  const onTap = useCallback(
    (t: number) => {
      const elapsed = Math.max(1, Math.round(t - zero.current));
      debugMark({ elapsed, tapPerf: t });
      if (sound) vibrate(30);
      setView('done');
      submit(elapsed, 'ok');
    },
    [submit, sound],
  );

  const onHidden = useCallback(() => {
    setView('void');
    submit(null, 'void');
  }, [submit]);

  if (view === 'gray')
    return <GrayScreen onTap={onTap} onHidden={onHidden} clock={state.settings.clock} zeroRef={zero} target={target} />;

  if (view === 'ready') {
    return (
      <div className="page solo-page">
        <p className="round-label">{roundLabel(state)}</p>
        <p className="center muted">Tienes que contar:</p>
        <TimeDisplay ms={target} size="xl" testId="target-time" />
        {state.settings.no_over && <p className="center warn">⚠️ Sin pasarse: si te pasas, quedas detrás</p>}
        <button
          className="start-zone"
          data-testid="start-zone"
          onPointerDown={(e) => {
            e.preventDefault();
            start(eventTime(e));
          }}
        >
          <span className="start-zone-big">Toca para empezar</span>
          <span className="start-zone-small">La pantalla se apagará. Vuelve a tocar cuando creas que ha pasado el tiempo.</span>
        </button>
        <GameFooter state={state} session={session} run={run} />
      </div>
    );
  }

  return (
    <div className={`page done-page ${view === 'void' ? 'is-void' : ''}`}>
      <DoneScreen state={state} voided={view === 'void'} spectator={!playing} />
      <GameFooter state={state} session={session} run={run} />
    </div>
  );
}
