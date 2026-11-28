import { useCallback, useEffect, useRef, useState } from 'react';
import { isSynced, serverToPerf, syncClock } from '../lib/clock';
import { vibrate } from '../lib/sound';
import { DoneScreen, debugMark, eventTime, useSubmit } from '../components/Blind';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

type View = 'wait' | 'done' | 'early' | 'void';

/**
 * Reflejos: pantalla roja; en un instante al azar (go_at del servidor) se pone verde.
 * Se mide desde el instante teórico del verde, igual que el 0 de ¡Clavado!. Tocar antes = salida en falso.
 */
export function ReflexCounting({ state, session, run, refresh }: PhaseProps) {
  const goAt = state.go_at ?? 0;
  const playing = (state.participant_ids ?? []).includes(state.me_id);
  const status = state.my_attempt?.status;
  const initial: View = !playing
    ? 'done'
    : status && status !== 'pending'
      ? status === 'early'
        ? 'early'
        : status === 'void'
          ? 'void'
          : 'done'
      : 'wait';
  const [view, setView] = useState<View>(initial);
  const [green, setGreen] = useState(false);
  const [timeUp, setTimeUp] = useState(false);
  const zero = useRef(serverToPerf(goAt));
  const done = useRef(initial !== 'wait');
  const submit = useSubmit(state, session, refresh);
  const [reaction, setReaction] = useState<number | null>(null);

  // Hasta el verde se recalcula el instante por si mejora la medida del reloj
  useEffect(() => {
    if (view !== 'wait') return;
    let raf = 0;
    const loop = () => {
      if (!green) zero.current = serverToPerf(goAt);
      if (performance.now() >= zero.current) {
        if (!green) {
          debugMark({ zeroPerf: zero.current, zeroEpoch: performance.timeOrigin + zero.current });
          setGreen(true);
        }
        if (performance.now() - zero.current > 6000) {
          setTimeUp(true);
          setView('done');
          return;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [view, goAt, green]);

  // Cambiar de app a mitad = nulo (recargar no)
  useEffect(() => {
    if (view !== 'wait') return;
    let unloading = false;
    const hide = () => {
      unloading = true;
    };
    const vis = () => {
      if (document.visibilityState === 'hidden' && !unloading && !done.current) {
        done.current = true;
        setView('void');
        submit(null, 'void');
      }
    };
    window.addEventListener('pagehide', hide);
    window.addEventListener('beforeunload', hide);
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('beforeunload', hide);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [view, submit]);

  const onTap = useCallback(
    async (t: number) => {
      if (done.current) return;
      done.current = true;
      if (!isSynced()) {
        await syncClock();
        zero.current = serverToPerf(goAt);
      }
      const ms = Math.round(t - zero.current);
      if (ms < 0) {
        debugMark({ elapsed: ms, tapPerf: t });
        vibrate(200);
        setView('early');
        submit(null, 'early');
        return;
      }
      const elapsed = Math.max(1, ms);
      debugMark({ elapsed, tapPerf: t, zeroPerf: zero.current });
      setReaction(elapsed);
      setView('done');
      submit(elapsed, 'ok');
    },
    [goAt, submit],
  );

  if (view === 'wait') {
    return (
      <div
        className={`reflex-screen ${green ? 'is-green' : 'is-red'}`}
        role="button"
        aria-label={green ? '¡Toca ya!' : 'Espera al verde'}
        data-testid="reflex-screen"
        data-green={green ? '1' : '0'}
        onPointerDown={(e) => {
          e.preventDefault();
          onTap(eventTime(e));
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span className="reflex-text">{green ? '¡YA!' : 'Espera…'}</span>
      </div>
    );
  }

  return (
    <div className={`page done-page ${view === 'early' || view === 'void' ? 'is-void' : ''}`}>
      <DoneScreen
        state={state}
        spectator={!playing}
        voided={view === 'void'}
        timeUp={timeUp}
        icon={view === 'early' ? '🚫' : !playing ? '👀' : timeUp ? '⌛' : '⚡'}
        title={view === 'early' ? '¡Salida en falso!' : undefined}
        note={view === 'early' ? 'Has tocado antes del verde.' : reaction ? `Tu reacción: ${reaction} ms` : undefined}
      />
      <GameFooter state={state} session={session} run={run} />
    </div>
  );
}
