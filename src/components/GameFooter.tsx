import { useState } from 'react';
import { api } from '../lib/api';
import type { GameState, Session } from '../lib/types';
import { ExitLink, useUi } from './ui';

/** Pie de las pantallas de juego: "Salir al menú" y, para el anfitrión, opciones extra. */
export function GameFooter({
  state,
  session,
  run,
}: {
  state: GameState;
  session: Session;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const { confirm } = useUi();
  const [open, setOpen] = useState(false);
  const inGame = state.phase !== 'lobby' && state.phase !== 'final';

  const ask = async (title: string, body: string, ok: string, fn: () => Promise<unknown>) => {
    setOpen(false);
    if (await confirm({ title, body, ok, danger: true })) run(fn);
  };

  return (
    <div className="footer-links">
      {state.is_host && inGame && (
        <button className="link" onClick={() => setOpen(true)}>
          ⚙️ Opciones del anfitrión
        </button>
      )}
      <ExitLink />
      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Opciones del anfitrión</h3>
            <p className="modal-body">
              PIN de anfitrión: <b>{state.host_pin}</b>
            </p>
            {state.phase === 'counting' && (
              <button
                className="btn btn-primary"
                onClick={() =>
                  ask(
                    '¿Cerrar la ronda ya?',
                    'Quien no haya parado todavía queda como "no paró" (último de la ronda).',
                    'Cerrar ronda',
                    () => api.closeRound(session, state.round),
                  )
                }
              >
                Cerrar la ronda ya
              </button>
            )}
            <button
              className="btn btn-primary"
              onClick={() =>
                ask(
                  '¿Terminar ya?',
                  'Se verán los resultados con las rondas jugadas hasta ahora. La ronda a medias no cuenta.',
                  'Terminar',
                  () => api.finishEarly(session),
                )
              }
            >
              Terminar y ver resultados
            </button>
            <button
              className="btn btn-danger"
              onClick={() =>
                ask(
                  '¿Volver a la sala de espera?',
                  'Se borran los tiempos y puntos de esta partida. Los jugadores se quedan en la sala.',
                  'Volver a empezar',
                  () => api.restart(session),
                )
              }
            >
              Volver a la sala de espera
            </button>
            <button className="btn btn-ghost" onClick={() => setOpen(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
