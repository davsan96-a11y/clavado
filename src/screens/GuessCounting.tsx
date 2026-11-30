import { useState } from 'react';
import { api } from '../lib/api';
import { serverNow } from '../lib/clock';
import { fmtNum, roundLabel } from '../lib/game';
import { DoneScreen } from '../components/Blind';
import { useSecondsLeft, useUi } from '../components/ui';
import { GameFooter } from '../components/GameFooter';
import { Estimator } from '../components/Estimator';
import type { PhaseProps } from './Game';

/** "3,49" o "3.49" → 3.49; "12.000" (miles) → 12000; "1.969" → 1969 */
export function parseNumber(txt: string): number | null {
  const t = txt.trim().replace(/\s/g, '');
  if (!t) return null;
  const v = Number(
    t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t,
  );
  return Number.isFinite(v) ? v : null;
}

/** Adivina el número: pregunta + número; se envía una vez */
export function GuessCounting({ state, session, run }: PhaseProps) {
  const { toast } = useUi();
  const playing = (state.participant_ids ?? []).includes(state.me_id);
  const sent = state.my_attempt && state.my_attempt.status !== 'pending';
  const left = useSecondsLeft(state.deadline, serverNow);
  const [txt, setTxt] = useState('');
  const [busy, setBusy] = useState(false);
  const isYear = /^¿En qué año/.test(state.question ?? '');

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = parseNumber(txt);
    if (v === null) return toast('Escribe un número');
    setBusy(true);
    await run(() => api.answer(session, state.round, v));
    setBusy(false);
  };

  if (!playing || sent) {
    return (
      <div className="page done-page">
        <div className="done-question">{state.question}</div>
        <DoneScreen
          state={state}
          spectator={!playing}
          icon={!playing ? '👀' : '🔢'}
          title={!playing ? 'Están pensando…' : '¡Respuesta enviada!'}
          note={
            sent && state.my_attempt?.answer != null
              ? `Has dicho ${fmtNum(state.my_attempt.answer, isYear)}${state.unit ? ` ${state.unit}` : ''}`
              : undefined
          }
        />
        <GameFooter state={state} session={session} run={run} />
      </div>
    );
  }

  return (
    <form className="page guess-page" onSubmit={send}>
      <p className="round-label">{roundLabel(state)}</p>
      <div className="card question-card">
        <p className="question-text" data-testid="question">
          {state.question}
        </p>
      </div>
      {state.settings.input === 'slider' ? (
        <Estimator
          unit={state.unit}
          busy={busy}
          onSend={async (v) => {
            setBusy(true);
            await run(() => api.answer(session, state.round, v));
            setBusy(false);
          }}
        />
      ) : (
      <>
      <label className="field">
        <span className="label">Tu respuesta{state.unit ? ` (${state.unit})` : ''}</span>
        <div className="answer-row">
          <input
            className="input input-answer"
            value={txt}
            onChange={(e) => setTxt(e.target.value.replace(/[^0-9.,\-\s]/g, '').slice(0, 16))}
            inputMode="decimal"
            autoComplete="off"
            placeholder={isYear ? '1985' : '0'}
            aria-label="Tu respuesta"
            autoFocus
          />
          {state.unit && <span className="answer-unit">{state.unit}</span>}
        </div>
      </label>
      {state.settings.no_over && <p className="warn center">⚠️ Sin pasarse: si dices más que la respuesta, quedas detrás</p>}
      <button className="btn btn-primary" type="submit" disabled={busy || !txt.trim()}>
        Enviar
      </button>
      </>
      )}
      <p className="center muted small">
        Quedan <b data-testid="guess-left">{left}</b> s · {(state.done_ids ?? []).length} de{' '}
        {(state.participant_ids ?? []).length} han contestado
      </p>
      <GameFooter state={state} session={session} run={run} />
    </form>
  );
}
