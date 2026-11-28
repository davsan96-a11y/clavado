import { useCallback, useEffect, useRef } from 'react';
import { api, ApiError } from '../lib/api';
import { useGameState } from '../lib/useGameState';
import { useWakeLock } from '../lib/wakeLock';
import { roughSync, serverNow, syncClock } from '../lib/clock';
import { clearSoloStarts } from '../lib/session';
import type { GameState, Session } from '../lib/types';
import { OfflineBanner, Snow, useUi } from '../components/ui';
import { Lobby } from './Lobby';
import { Choosing } from './Choosing';
import { Target } from './Target';
import { Counting } from './Counting';
import { SoloCounting } from './SoloCounting';
import { ReflexCounting } from './ReflexCounting';
import { GuessCounting } from './GuessCounting';
import { AuctionCounting } from './AuctionCounting';
import { Results } from './Results';
import { Final } from './Final';

export interface PhaseProps {
  state: GameState;
  session: Session;
  /** Ejecuta una acción de la partida mostrando errores en un toast. Devuelve true si fue bien. */
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  refresh: () => Promise<void>;
}

export function Game({ session, onSessionLost }: { session: Session; onSessionLost: (msg: string) => void }) {
  const { toast } = useUi();
  const { state, offline, act, refresh } = useGameState(session, onSessionLost);
  useWakeLock(true);

  // Reloj del servidor: medida buena al entrar y antes de cada cuenta atrás
  useEffect(() => {
    syncClock();
  }, []);
  useEffect(() => {
    if (state) roughSync(state.server_now);
  }, [state]);
  const phase = state?.phase;
  useEffect(() => {
    if (phase === 'target' || phase === 'choosing') syncClock(3);
    if (phase === 'lobby' || phase === 'final') clearSoloStarts(session.roomCode);
  }, [phase, session.roomCode]);

  // Tema de la sala en toda la página
  const theme = state?.settings.theme ?? 'neutral';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => {
      document.documentElement.dataset.theme = 'neutral';
    };
  }, [theme]);

  // Cada fase o ronda nueva empieza arriba del todo
  const screenKey = `${state?.phase}-${state?.round}`;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screenKey]);

  // Plazos vencidos (elegir tiempo, ronda que no acaba): cualquier móvil avisa al servidor
  const stateRef = useRef(state);
  stateRef.current = state;
  const lastTick = useRef(0);
  useEffect(() => {
    const t = window.setInterval(() => {
      const s = stateRef.current;
      if (!s) return;
      const due =
        s.phase === 'choosing' ? s.choose_deadline : s.phase === 'counting' ? s.deadline : null;
      if (!due || serverNow() < due + 400) return;
      if (Date.now() - lastTick.current < 2500) return;
      lastTick.current = Date.now();
      api
        .tick(session, s.round)
        .then(() => refresh())
        .catch(() => {});
    }, 1000);
    return () => window.clearInterval(t);
  }, [session, refresh]);

  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await act(fn);
        return true;
      } catch (e) {
        if (e instanceof ApiError && (e.kind === 'auth' || e.kind === 'no_room')) {
          onSessionLost(e.message);
        } else {
          toast(e instanceof ApiError ? e.message : 'Algo ha fallado, inténtalo otra vez');
        }
        return false;
      }
    },
    [act, toast, onSessionLost],
  );

  if (!state) {
    return (
      <div className="page center-page">
        <OfflineBanner show={offline} />
        <div className="big-emoji spin">⏱️</div>
        <p className="muted">Entrando en la sala…</p>
      </div>
    );
  }

  const props: PhaseProps = { state, session, run, refresh };
  let screen;
  switch (state.phase) {
    case 'lobby':
      screen = <Lobby {...props} />;
      break;
    case 'choosing':
      screen = <Choosing key={state.round} {...props} />;
      break;
    case 'target':
      screen = <Target key={state.round} {...props} />;
      break;
    case 'counting': {
      const g = state.settings.game;
      screen =
        g === 'reflex' ? (
          <ReflexCounting key={state.round} {...props} />
        ) : g === 'guess' ? (
          <GuessCounting key={state.round} {...props} />
        ) : g === 'auction' ? (
          <AuctionCounting key={state.round} {...props} />
        ) : state.settings.start === 'solo' ? (
          <SoloCounting key={state.round} {...props} />
        ) : (
          <Counting key={state.round} {...props} />
        );
      break;
    }
    case 'results':
      screen = <Results key={state.round} {...props} />;
      break;
    default:
      screen = <Final {...props} />;
  }
  return (
    <>
      <OfflineBanner show={offline} />
      {theme === 'xmas' && state.phase !== 'counting' && <Snow />}
      <div data-phase={state.phase} className="phase-wrap">
        {screen}
      </div>
    </>
  );
}
