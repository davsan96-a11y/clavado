import { useCallback, useEffect, useRef, useState } from 'react';
import { isSynced, serverToPerf, syncClock } from '../lib/clock';
import { beep, vibrate } from '../lib/sound';
import { roundLabel } from '../lib/game';
import { DoneScreen, GrayScreen, debugMark, useSubmit } from '../components/Blind';
import { TimeDisplay } from '../components/TimeDisplay';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

type View = 'countdown' | 'gray' | 'done' | 'void';

/**
 * "Todos a la vez": 3, 2, 1 sincronizado con el servidor y, en el 0, pantalla gris.
 * El 0 es el instante teórico `go_at` pasado al reloj local: todos empiezan a la vez y, si alguien
 * recarga a mitad, sigue contando desde el 0 real.
 */
export function Counting({ state, session, run, refresh }: PhaseProps) {
  const target = state.target_ms ?? 0;
  const goAt = state.go_at ?? 0;
  const playing = (state.participant_ids ?? []).includes(state.me_id);
  const already = state.my_attempt && state.my_attempt.status !== 'pending';
  const [view, setView] = useState<View>(already ? (state.my_attempt?.status === 'void' ? 'void' : 'done') : 'countdown');
  const [count, setCount] = useState<number | null>(null);
  const [timeUp, setTimeUp] = useState(false);
  const zero = useRef(serverToPerf(goAt));
  const frozen = useRef(false);
  const submit = useSubmit(state, session, refresh);
  const sound = state.settings.sound;

  // Si el servidor ya tiene mi intento (recarga, otro dispositivo), lo respeto
  useEffect(() => {
    if (already && view !== 'done' && view !== 'void') setView(state.my_attempt?.status === 'void' ? 'void' : 'done');
  }, [already]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bucle de la cuenta atrás (rAF): hasta el 0 se recalcula por si mejora la medida del reloj
  useEffect(() => {
    if (view !== 'countdown') return;
    let raf = 0;
    let last: number | null = null;
    const tick = () => {
      const now = performance.now();
      if (!frozen.current) zero.current = serverToPerf(goAt);
      const rem = zero.current - now;
      if (rem > 0) {
        const n = Math.ceil(rem / 1000);
        if (n !== last) {
          last = n;
          setCount(n);
          if (sound && n <= 3) {
            beep(660, 110);
            vibrate(40);
          }
        }
        raf = requestAnimationFrame(tick);
        return;
      }
      // Si aún no hay medida buena del reloj (p. ej. recién recargado), el 0 se recalcula al tocar
      frozen.current = isSynced();
      debugMark({ zeroPerf: zero.current, zeroEpoch: performance.timeOrigin + zero.current });
      if (rem > -1000 && sound) {
        beep(990, 260, 0.3);
        vibrate(120);
      }
      setView(playing ? 'gray' : 'done');
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [view, goAt, sound, playing]);

  // Plazo local: pasado objetivo × 3 + 10 s ya no tiene sentido seguir esperando el toque
  useEffect(() => {
    if (view !== 'gray') return;
    const ms = zero.current + target * 3 + 10000 - performance.now();
    const t = window.setTimeout(() => {
      setTimeUp(true);
      setView('done');
    }, Math.max(0, ms));
    return () => window.clearTimeout(t);
  }, [view, target]);

  const onTap = useCallback(
    async (t: number) => {
      setView('done');
      if (sound) vibrate(30);
      if (!frozen.current) {
        // El instante del toque (t) ya está fijado; solo falta saber bien dónde cayó el 0
        await syncClock();
        zero.current = serverToPerf(goAt);
        frozen.current = true;
      }
      const elapsed = Math.max(1, Math.round(t - zero.current));
      debugMark({ elapsed, tapPerf: t, zeroPerf: zero.current, zeroEpoch: performance.timeOrigin + zero.current });
      submit(elapsed, 'ok');
    },
    [submit, sound, goAt],
  );

  const onHidden = useCallback(() => {
    setView('void');
    submit(null, 'void');
  }, [submit]);

  if (view === 'gray')
    return <GrayScreen onTap={onTap} onHidden={onHidden} clock={state.settings.clock} zeroRef={zero} target={target} />;

  if (view === 'countdown') {
    return (
      <div className="page countdown-page">
        <p className="round-label">{roundLabel(state)}</p>
        <TimeDisplay ms={target} size="md" caption={false} />
        <div className="countdown-num" data-testid="countdown" key={count ?? 'x'}>
          {count === null || count > 3 ? 'Prepárate…' : count}
        </div>
        <p className="center muted">{playing ? 'En el 0 la pantalla se apaga: ¡empieza a contar!' : 'Esta ronda la miras.'}</p>
      </div>
    );
  }

  return (
    <div className={`page done-page ${view === 'void' ? 'is-void' : ''}`}>
      <DoneScreen state={state} voided={view === 'void'} timeUp={timeUp} spectator={!playing} />
      <GameFooter state={state} session={session} run={run} />
    </div>
  );
}
