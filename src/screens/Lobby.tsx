import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../lib/api';
import { MODES, PRECISIONS, RANGE_PRESETS, isElimination, modeInfo } from '../lib/game';
import { humanTime, parseSeconds, secondsText } from '../lib/time';
import type { Settings } from '../lib/types';
import { HostBar, HostButton, Logo, QrCode, useUi } from '../components/ui';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

export function Lobby(props: PhaseProps) {
  const { state, session, run } = props;
  const { confirm } = useUi();
  const host = state.is_host;

  const kick = async (id: string, name: string) => {
    if (await confirm({ title: `¿Expulsar a ${name}?`, ok: 'Expulsar', danger: true }))
      run(() => api.kick(session, id));
  };

  return (
    <div className={`page ${host ? 'has-hostbar' : ''}`}>
      <Logo small />
      <div className="card room-card">
        <div className="room-code-wrap">
          <span className="label">Código de la sala</span>
          <b className="room-code" data-testid="room-code">
            {state.code}
          </b>
          {host && (
            <span className="muted small">
              PIN de anfitrión: <b data-testid="host-pin">{state.host_pin}</b>
            </span>
          )}
        </div>
        <QrCode code={state.code} className="qr" />
      </div>

      <div className="card">
        <span className="label">Jugadores ({state.players.length})</span>
        <ul className="player-list" data-testid="player-list">
          {state.players.map((p) => (
            <li key={p.id} className={p.id === state.me_id ? 'is-me' : ''}>
              <span className="pl-emoji">{p.emoji}</span>
              <span className="pl-name">
                {p.name}
                {p.is_host && <span className="tag">anfitrión</span>}
                {p.id === state.me_id && <span className="tag tag-soft">tú</span>}
              </span>
              {host && !p.is_host && (
                <button className="kick" aria-label={`Expulsar a ${p.name}`} onClick={() => kick(p.id, p.name)}>
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {host ? <SettingsEditor {...props} /> : <SettingsSummary s={state.settings} />}

      {!host && <p className="center muted waiting-dots">Esperando a que el anfitrión empiece</p>}

      <GameFooter state={state} session={session} run={run} />

      {host && (
        <HostBar pin={state.host_pin}>
          <HostButton onClick={() => run(() => api.start(session))}>Empezar partida</HostButton>
        </HostBar>
      )}
    </div>
  );
}

function SettingsSummary({ s }: { s: Settings }) {
  const m = modeInfo(s.mode);
  return (
    <div className="card">
      <span className="label">Así se va a jugar</span>
      <p className="summary-mode">
        <span className="mode-icon">{m.icon}</span> <b>{m.name}</b> · {m.desc.toLowerCase()}
      </p>
      <div className="chips-row">
        <span className="chip">{s.start === 'together' ? '3, 2, 1… todos a la vez' : 'Cada uno a su ritmo'}</span>
        {!isElimination(s) && <span className="chip">{s.rounds} rondas</span>}
        <span className="chip">
          De {humanTime(s.min_ms)} a {humanTime(s.max_ms)}
        </span>
        {s.no_over && <span className="chip">Sin pasarse</span>}
        <span className="chip">{s.scoring === 'position' ? 'Puntos por puesto' : 'Puntos por precisión'}</span>
      </div>
    </div>
  );
}

function SettingsEditor({ state, session, run, refresh }: PhaseProps) {
  const [s, setS] = useState<Settings>(state.settings);
  const pending = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  // Lo del servidor manda (p. ej. otro móvil anfitrión), salvo mientras hay cambios nuestros en vuelo:
  // una respuesta antigua no debe pisar lo que se acaba de tocar.
  useEffect(() => {
    if (pending.current === 0) setS(state.settings);
  }, [state.settings]);

  // Los cambios van en fila, para que el último toque sea el que se queda en el servidor
  const update = (patch: Partial<Settings>) => {
    setS((cur) => ({ ...cur, ...patch }));
    pending.current++;
    chain.current = chain.current
      .then(() => run(() => api.updateSettings(session, patch)))
      .finally(() => {
        pending.current--;
        if (pending.current === 0) refresh();
      });
  };

  return (
    <>
      <div className="card">
        <span className="label">Modo de juego</span>
        <div className="mode-grid" role="radiogroup" aria-label="Modo de juego">
          {MODES.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={s.mode === m.id}
              className={`mode-btn ${s.mode === m.id ? 'is-on' : ''}`}
              onClick={() => s.mode !== m.id && update({ mode: m.id })}
            >
              <span className="mode-icon">{m.icon}</span>
              <b>{m.name}</b>
              <span className="small muted">{m.desc}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <Row label="Cómo se empieza">
          <Seg
            label="Cómo se empieza"
            value={s.start}
            options={[
              ['together', 'Todos a la vez'],
              ['solo', 'A su ritmo'],
            ]}
            onChange={(v) => update({ start: v as Settings['start'] })}
          />
        </Row>
        <p className="muted small">
          {s.start === 'together'
            ? 'Cuenta atrás 3, 2, 1 en todos los móviles y la pantalla se apaga a la vez.'
            : 'Cada uno toca para empezar a contar y vuelve a tocar para parar.'}
        </p>
        {!isElimination(s) && (
          <Row label="Rondas">
            <Stepper
              label="Rondas"
              value={s.rounds}
              min={3}
              max={20}
              onChange={(v) => update({ rounds: v })}
            />
          </Row>
        )}
      </div>

      <div className="card">
        <span className="label">Tiempos</span>
        <div className="chips-row">
          {RANGE_PRESETS.map((p) => (
            <button
              key={p.label}
              className={`chip chip-btn ${s.min_ms === p.min && s.max_ms === p.max ? 'chip-on' : ''}`}
              onClick={() => update({ min_ms: p.min, max_ms: p.max })}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="range-row">
          <SecondsInput label="Mínimo" ms={s.min_ms} onCommit={(v) => update({ min_ms: v })} />
          <span className="muted">a</span>
          <SecondsInput label="Máximo" ms={s.max_ms} onCommit={(v) => update({ max_ms: v })} />
          <span className="muted">seg</span>
        </div>
        <Row label="Precisión">
          <Seg
            label="Precisión"
            value={s.precision}
            options={PRECISIONS.map((p) => [p.id, p.label])}
            onChange={(v) => update({ precision: v as Settings['precision'] })}
          />
        </Row>
        <p className="muted small">
          Ejemplo: {PRECISIONS.find((p) => p.id === s.precision)?.example}
          {(s.mode === 'king' || s.mode === 'turns' || s.mode === 'host') &&
            ' · quien elige puede poner cualquier tiempo dentro del rango'}
        </p>
      </div>

      <div className="card">
        <span className="label">Puntuación</span>
        <Row label="Puntos">
          <Seg
            label="Puntos"
            value={s.scoring}
            options={[
              ['position', 'Por puesto'],
              ['precision', 'Por precisión'],
            ]}
            onChange={(v) => update({ scoring: v as Settings['scoring'] })}
          />
        </Row>
        <p className="muted small">
          {s.scoring === 'position'
            ? '10, 8, 6, 5, 4, 3, 2 y 1 punto según el puesto en cada ronda.'
            : 'Hasta 100 puntos por ronda según lo cerca que te quedes.'}
        </p>
        <Toggle
          label="Sin pasarse"
          hint="Quien se pasa del tiempo queda detrás de todos los que no se pasan"
          on={s.no_over}
          onChange={(v) => update({ no_over: v })}
        />
        <Toggle
          label="Bonus ¡Clavado!"
          hint={`Si lo clavas (error ≤ 1 %): +${s.scoring === 'position' ? 3 : 25} puntos`}
          on={s.bonus}
          onChange={(v) => update({ bonus: v })}
        />
      </div>

      <div className="card">
        <span className="label">Ambiente</span>
        <Toggle label="Sonido y vibración" hint="Pitidos en el 3, 2, 1" on={s.sound} onChange={(v) => update({ sound: v })} />
        <Row label="Tema">
          <Seg
            label="Tema"
            value={s.theme}
            options={[
              ['neutral', 'Neutro'],
              ['xmas', '🎄 Navidad'],
            ]}
            onChange={(v) => update({ theme: v as Settings['theme'] })}
          />
        </Row>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row-between">
      <span className="text">{label}</span>
      {children}
    </div>
  );
}

function Seg({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          className={`seg-btn ${value === v ? 'is-on' : ''}`}
          onClick={() => value !== v && onChange(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="stepper" aria-label={label}>
      <button aria-label={`Menos ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <b data-testid="rounds-value">{value}</b>
      <button aria-label={`Más ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

function Toggle({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint?: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className="toggle-row" onClick={() => onChange(!on)}>
      <span className="toggle-text">
        <span className="text">{label}</span>
        {hint && <span className="muted small">{hint}</span>}
      </span>
      <span className={`switch ${on ? 'is-on' : ''}`} aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

function SecondsInput({ label, ms, onCommit }: { label: string; ms: number; onCommit: (v: number) => void }) {
  const [txt, setTxt] = useState(secondsText(ms));
  useEffect(() => setTxt(secondsText(ms)), [ms]);
  const commit = () => {
    const v = parseSeconds(txt);
    if (v === null || v === ms) return setTxt(secondsText(ms));
    onCommit(Math.min(300000, Math.max(50, v)));
  };
  return (
    <input
      className="input input-small"
      value={txt}
      inputMode="decimal"
      aria-label={`${label} en segundos`}
      onChange={(e) => setTxt(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 7))}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
