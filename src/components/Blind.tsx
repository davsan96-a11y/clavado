import { useEffect, useRef } from 'react';
import type { GameState, Session } from '../lib/types';
import { api } from '../lib/api';
import { playerById } from '../lib/game';
import { formatTime } from '../lib/time';
import { PlayerChip } from './ui';

/** Instante del evento en el reloj de performance.now() (algunos navegadores antiguos dan otra base) */
export function eventTime(e: { timeStamp: number }) {
  const now = performance.now();
  const ts = e.timeStamp;
  return ts > 0 && Math.abs(now - ts) < 1000 ? ts : now;
}

/** Datos para las pruebas automáticas: cuándo fue el 0 y cuánto midió este móvil */
export function debugMark(data: Record<string, number>) {
  const w = window as unknown as { __clvDebug?: Record<string, number> };
  w.__clvDebug = { ...(w.__clvDebug ?? {}), ...data };
}

/**
 * Pantalla gris lisa: sin reloj ni animaciones. Solo cuenta el primer dedo (pointerdown).
 * Si la app pasa a segundo plano mientras está visible, el intento es nulo.
 */
export function GrayScreen({
  onTap,
  onHidden,
  clock = 'hidden',
  zeroRef,
  target,
}: {
  onTap: (t: number) => void;
  onHidden: () => void;
  /** Reto del 10: cronómetro visible, o que desaparece a los 3 s */
  clock?: 'hidden' | 'fade' | 'visible';
  zeroRef?: { current: number };
  /** Tiempo que hay que clavar, como recordatorio fijo (no corre) */
  target?: number;
}) {
  const done = useRef(false);
  const digits = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (clock === 'hidden' || !zeroRef) return;
    let raf = 0;
    const loop = () => {
      const el = performance.now() - zeroRef.current;
      if (digits.current) {
        const hide = clock === 'fade' && el >= 3000;
        digits.current.textContent = hide ? '··:··.···' : formatTime(Math.max(0, el));
        digits.current.classList.toggle('is-hidden', hide);
      }
      if (!done.current) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [clock, zeroRef]);
  useEffect(() => {
    // Al recargar o cerrar la página también llega "hidden", pero antes llega `pagehide`: eso no es
    // cambiar de app, y al volver se sigue contando desde el 0 real.
    let unloading = false;
    const hide = () => {
      unloading = true;
    };
    const vis = () => {
      if (document.visibilityState === 'hidden' && !done.current && !unloading) {
        done.current = true;
        onHidden();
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
  }, [onHidden]);
  return (
    <div
      className="gray-screen"
      role="button"
      aria-label="Toca cuando creas que ha pasado el tiempo"
      data-testid="gray-screen"
      onPointerDown={(e) => {
        e.preventDefault();
        if (done.current) return;
        done.current = true;
        onTap(eventTime(e));
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {target !== undefined && (
        <div className="gray-target" data-testid="gray-target">
          <span>Tienes que clavar</span>
          <b>{formatTime(target)}</b>
        </div>
      )}
      {clock !== 'hidden' && (
        <div className="live-clock" ref={digits} data-testid="live-clock">
          00:00.000
        </div>
      )}
    </div>
  );
}

/** Tras parar: "¡Hecho! Espera a los demás" con quién falta */
export function DoneScreen({
  state,
  voided,
  timeUp,
  spectator,
  title,
  icon,
  note,
  secret,
}: {
  state: GameState;
  voided?: boolean;
  timeUp?: boolean;
  spectator?: boolean;
  title?: string;
  icon?: string;
  note?: string;
  /** Subasta: no se enseña quién ha soltado ya (faroles) */
  secret?: boolean;
}) {
  const participants = state.participant_ids ?? [];
  const done = state.done_ids ?? [];
  return (
    <div className="done-screen" data-testid="done-screen">
      <div className="done-icon">{icon ?? (spectator ? '👀' : voided ? '🙈' : timeUp ? '⌛' : '✋')}</div>
      <h1 className="done-title">
        {title ??
          (spectator ? 'Están jugando…' : voided ? 'Intento nulo' : timeUp ? 'Se acabó el tiempo' : '¡Hecho!')}
      </h1>
      {voided && <p>Has salido de la app mientras jugabas.</p>}
      {note && <p className="done-note">{note}</p>}
      <p className="done-sub">{spectator ? 'Esta ronda la miras' : 'Espera a los demás'}</p>
      {secret ? null : (
        <>
      <p className="done-count" data-testid="done-count">
        {done.length} de {participants.length} han terminado
      </p>
      <div className="chips-row center-chips">
        {participants.map((id) => {
          const p = playerById(state, id);
          return p ? <PlayerChip key={id} p={p} me={state.me_id} state={done.includes(id) ? 'on' : 'off'} /> : null;
        })}
      </div>
        </>
      )}
    </div>
  );
}

/**
 * Envía el resultado y, si falla la red, lo reintenta cada 3 s hasta que el servidor lo tenga
 * (el servidor ignora envíos repetidos).
 */
export function useSubmit(state: GameState, session: Session, refresh: () => Promise<void>) {
  const pending = useRef<{ elapsed: number | null; status: 'ok' | 'void' | 'early' } | null>(null);
  const serverPending = state.my_attempt?.status === 'pending';
  const serverPendingRef = useRef(serverPending);
  serverPendingRef.current = serverPending;

  const send = async () => {
    const p = pending.current;
    if (!p) return;
    try {
      await api.submit(session, state.round, p.elapsed, p.status);
      await refresh();
    } catch {
      /* se reintenta */
    }
  };

  useEffect(() => {
    const t = window.setInterval(() => {
      if (pending.current && serverPendingRef.current) send();
    }, 3000);
    return () => window.clearInterval(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return (elapsed: number | null, status: 'ok' | 'void' | 'early') => {
    pending.current = { elapsed, status };
    send();
  };
}
