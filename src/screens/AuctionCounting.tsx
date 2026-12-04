import { useCallback, useEffect, useRef, useState } from 'react';
import { isSynced, serverToPerf, syncClock } from '../lib/clock';
import { beep, vibrate } from '../lib/sound';
import { roundLabel, stars } from '../lib/game';
import { formatTime } from '../lib/time';
import { DoneScreen, debugMark, eventTime, useSubmit } from '../components/Blind';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

type View = 'live' | 'done';

/**
 * Subasta de segundos: antes del 0 hay que poner el dedo en el botón. En el 0 empieza a correr tu tiempo;
 * al soltar, eso es tu puja (y lo pagas). Si no estabas pulsando en el 0, pujas 0.
 */
export function AuctionCounting({ state, session, run, refresh }: PhaseProps) {
  const goAt = state.go_at ?? 0;
  const bank = state.my_bank_left ?? 0;
  const playing = (state.participant_ids ?? []).includes(state.me_id);
  const already = !!state.my_attempt && state.my_attempt.status !== 'pending';
  const [view, setView] = useState<View>(!playing || already ? 'done' : 'live');
  const [holding, setHolding] = useState(false);
  const [started, setStarted] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [bid, setBid] = useState<number | null>(already ? (state.my_attempt?.elapsed_ms ?? 0) : null);
  const zero = useRef(serverToPerf(goAt));
  const frozen = useRef(false);
  const holdingRef = useRef(false);
  const pointer = useRef<number | null>(null);
  const done = useRef(!playing || already);
  const live = useRef<HTMLSpanElement>(null);
  const leftEl = useRef<HTMLSpanElement>(null);
  const submit = useSubmit(state, session, refresh);
  const sound = state.settings.sound;

  const finish = useCallback(
    async (t: number) => {
      if (done.current) return;
      done.current = true;
      if (!frozen.current) {
        await syncClock();
        zero.current = serverToPerf(goAt);
        frozen.current = true;
      }
      const ms = Math.min(bank, Math.max(0, Math.round(t - zero.current)));
      debugMark({ elapsed: ms, tapPerf: t, zeroPerf: zero.current });
      setBid(ms);
      setView('done');
      if (sound) vibrate(30);
      submit(ms, 'ok');
    },
    [bank, goAt, submit, sound],
  );

  // Cuenta atrás y tiempo que corre mientras se aguanta
  useEffect(() => {
    if (view !== 'live') return;
    let raf = 0;
    let last: number | null = null;
    const loop = () => {
      const now = performance.now();
      if (!frozen.current) zero.current = serverToPerf(goAt);
      const rem = zero.current - now;
      if (rem > 0) {
        const n = Math.ceil(rem / 1000);
        if (n !== last) {
          last = n;
          setCount(n);
          if (sound && n <= 3) beep(660, 110);
        }
      } else {
        if (!frozen.current) {
          frozen.current = isSynced();
          debugMark({ zeroPerf: zero.current, zeroEpoch: performance.timeOrigin + zero.current });
          if (sound && rem > -1000) beep(990, 220, 0.3);
          setStarted(true);
          // Si no estaba pulsando en el 0, no puja
          if (!holdingRef.current) {
            finish(zero.current);
            return;
          }
        }
        const el = Math.max(0, now - zero.current);
        if (live.current) live.current.textContent = formatTime(Math.min(el, bank));
        if (leftEl.current) leftEl.current.textContent = formatTime(Math.max(0, bank - el));
        if (el >= bank) {
          finish(zero.current + bank);
          return;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [view, goAt, bank, sound, finish]);

  // Cambiar de app mientras aguantas = soltar en ese momento
  useEffect(() => {
    if (view !== 'live') return;
    const vis = () => {
      if (document.visibilityState === 'hidden' && holdingRef.current && performance.now() >= zero.current) {
        finish(performance.now());
      }
    };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [view, finish]);

  const release = (e: React.PointerEvent) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    holdingRef.current = false;
    setHolding(false);
    const t = eventTime(e);
    if (t >= zero.current) finish(t);
  };

  if (view === 'done') {
    return (
      <div className="page done-page">
        <DoneScreen
          state={state}
          spectator={!playing}
          secret
          icon={!playing ? '👀' : '💰'}
          title={!playing ? 'Están pujando…' : bid ? '¡Puja hecha!' : 'No has pujado'}
          note={
            playing && bid !== null
              ? bid > 0
                ? `Has aguantado ${formatTime(bid)} (lo pagas de tu bolsa)`
                : 'No estabas pulsando en el 0: esta ronda no gastas nada.'
              : undefined
          }
        />
        <GameFooter state={state} session={session} run={run} />
      </div>
    );
  }

  return (
    <div className="page auction-page">
      <p className="round-label">{roundLabel(state)}</p>
      <p className="center">
        Se subasta <span className="prize-inline">{stars(state.prize)}</span>
      </p>
      {!started ? (
        <div className="countdown-num auction-count" data-testid="countdown" key={count ?? 'x'}>
          {count === null || count > 3 ? 'Pon el dedo' : count}
        </div>
      ) : state.settings.bank_hidden ? (
        <div className="auction-live" data-testid="auction-hidden">
          <span className="muted small">🤫 Bolsa oculta</span>
          <span className="auction-time">{holding ? '…' : '—'}</span>
          <span className="muted small">Cuenta de cabeza</span>
        </div>
      ) : (
        <div className="auction-live">
          <span className="muted small">Llevas</span>
          <span className="mono auction-time" ref={live}>
            00:00.000
          </span>
          <span className="muted small">
            Te quedan <span className="mono" ref={leftEl}>{formatTime(bank)}</span>
          </span>
        </div>
      )}
      <button
        className={`hold-btn ${holding ? 'is-holding' : ''}`}
        data-testid="hold-button"
        onPointerDown={(e) => {
          e.preventDefault();
          if (pointer.current !== null || done.current) return;
          // Una vez empezado no se puede entrar: hay que estar pulsando en el 0
          if (performance.now() >= zero.current) return;
          pointer.current = e.pointerId;
          try {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          } catch {
            /* nada */
          }
          holdingRef.current = true;
          setHolding(true);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        {holding ? (started ? 'Suelta cuando quieras' : 'Mantén…') : started ? '—' : 'Mantén pulsado'}
      </button>
      <p className="center muted small">
        {state.settings.bank_hidden ? 'Tu bolsa está oculta' : `Tu bolsa: ${formatTime(bank)}`} · Si no estás pulsando en
        el 0, no pujas.
      </p>
    </div>
  );
}
