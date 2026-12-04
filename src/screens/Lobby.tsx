import { BANK_CATS, BANK_TOTAL } from '../lib/bankCats';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../lib/api';
import {
  GAMES,
  MODES,
  PRECISIONS,
  RANGE_PRESETS,
  effectiveMode,
  gameInfo,
  isElimination,
  modeInfo,
  modesFor,
} from '../lib/game';
import { humanTime, parseSeconds, secondsText } from '../lib/time';
import type { CustomQuestion, Settings } from '../lib/types';
import { HostBar, HostButton, Logo, QrCode, useUi } from '../components/ui';
import { GameFooter } from '../components/GameFooter';
import type { PhaseProps } from './Game';

/**
 * Cambios de ajustes y preguntas que aún no han llegado al servidor. "Empezar" los espera: si no, al
 * tocar una opción y empezar enseguida, la partida arrancaba con la opción anterior.
 */
let pendingChanges: Promise<unknown> = Promise.resolve();
function queueChange<T>(fn: () => Promise<T>): Promise<T> {
  const p = pendingChanges.then(fn);
  pendingChanges = p.catch(() => {});
  return p;
}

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

      {host ? <SettingsEditor {...props} /> : <SettingsSummary {...props} />}

      {!host && <p className="center muted waiting-dots">Esperando a que el anfitrión empiece</p>}

      <GameFooter state={state} session={session} run={run} />

      {host && (
        <HostBar pin={state.host_pin}>
          <HostButton
            onClick={async () => {
              await pendingChanges;
              await run(() => api.start(session));
            }}
          >
            Empezar · {gameInfo(state.settings.game, state.settings.input).name}
          </HostButton>
        </HostBar>
      )}
    </div>
  );
}

function SettingsSummary({ state }: PhaseProps) {
  const s = state.settings;
  const g = gameInfo(s.game, s.input);
  const m = modeInfo(effectiveMode(s));
  return (
    <div className="card" data-testid="settings-summary">
      <span className="label">Vamos a jugar a</span>
      <p className="summary-mode">
        <span className="mode-icon">{g.icon}</span> <b>{g.name}</b>
      </p>
      <p className="muted small">{g.howto}</p>
      <div className="chips-row">
        {effectiveMode(s) !== 'classic' && (
          <span className="chip">
            {m.icon} {m.name}
          </span>
        )}
        {s.game === 'blind' && (
          <span className="chip">{s.start === 'together' ? '3, 2, 1… todos a la vez' : 'Cada uno a su ritmo'}</span>
        )}
        {!isElimination(s) && <span className="chip">{state.total_rounds} rondas</span>}
        {s.game === 'blind' && (
          <span className="chip">
            De {humanTime(s.min_ms)} a {humanTime(s.max_ms)}
          </span>
        )}
        {s.game === 'blind' && s.clock !== 'hidden' && (
          <span className="chip">{s.clock === 'fade' ? 'Cronómetro que se oculta' : 'Cronómetro visible'}</span>
        )}
        {s.game === 'guess' && s.input === 'slider' && <span className="chip">👁️ A ojo</span>}
        {s.game === 'guess' && (
          <span className="chip" data-testid="cats-summary">{s.source === 'years' ? catsLabel(s.cats) : 'Preguntas del anfitrión'}</span>
        )}
        {s.game === 'auction' && <span className="chip">Bolsa de {humanTime(s.bank_ms)}</span>}
        {s.game === 'auction' && s.bank_hidden && <span className="chip">🤫 Bolsa oculta</span>}
        {s.no_over && (s.game === 'blind' || s.game === 'guess') && <span className="chip">Sin pasarse</span>}
      </div>
    </div>
  );
}

function SettingsEditor({ state, session, run, refresh }: PhaseProps) {
  const [s, setS] = useState<Settings>(state.settings);
  const pending = useRef(0);
  // Lo del servidor manda (p. ej. otro móvil anfitrión), salvo mientras hay cambios nuestros en vuelo:
  // una respuesta antigua no debe pisar lo que se acaba de tocar.
  useEffect(() => {
    if (pending.current === 0) setS(state.settings);
  }, [state.settings]);

  // Los cambios van en fila, para que el último toque sea el que se queda en el servidor
  const update = (patch: Partial<Settings>) => {
    setS((cur) => ({ ...cur, ...patch }));
    pending.current++;
    queueChange(() => run(() => api.updateSettings(session, patch))).finally(() => {
      pending.current--;
      if (pending.current === 0) refresh();
    });
  };

  const g = s.game;
  const modes = MODES.filter((m) => modesFor(g).includes(m.id));
  const mode = modesFor(g).includes(s.mode) ? s.mode : 'classic';

  return (
    <>
      <div className="card">
        <span className="label">Juego</span>
        <div className="mode-grid" role="radiogroup" aria-label="Juego">
          {GAMES.map((x) => {
            const on = g === x.id && (!x.input || x.input === (s.input ?? 'type'));
            return (
            <button
              key={x.id + (x.input ?? '')}
              role="radio"
              aria-checked={on}
              className={`mode-btn game-btn ${on ? 'is-on' : ''}`}
              onClick={() => !on && update(x.input ? { game: x.id, input: x.input } : { game: x.id })}
            >
              <span className="mode-icon">{x.icon}</span>
              <b>{x.name}</b>
              <span className="small muted">{x.desc}</span>
            </button>
            );
          })}
        </div>
        <p className="muted small">{gameInfo(g, s.input).howto}</p>
      </div>

      {modes.length > 1 && (
        <div className="card">
          <span className="label">Modo</span>
          <div className="mode-grid" role="radiogroup" aria-label="Modo de juego">
            {modes.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={mode === m.id}
                className={`mode-btn ${mode === m.id ? 'is-on' : ''}`}
                onClick={() => mode !== m.id && update({ mode: m.id })}
              >
                <span className="mode-icon">{m.icon}</span>
                <b>{m.name}</b>
                <span className="small muted">
                  {g === 'reflex' && m.id === 'elimination' ? 'El más lento de cada ronda queda fuera' : m.desc}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        {g === 'blind' && (
          <>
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
          </>
        )}
        {!(isElimination({ ...s, mode })) && (
          <Row label="Rondas">
            <Stepper label="Rondas" value={s.rounds} min={3} max={20} onChange={(v) => update({ rounds: v })} />
          </Row>
        )}
        {g === 'auction' && (
          <>
            <Row label="Bolsa de cada jugador">
              <Seg
                label="Bolsa de cada jugador"
                value={String(s.bank_ms)}
                options={[
                  ['30000', '30 s'],
                  ['60000', '60 s'],
                  ['120000', '2 min'],
                ]}
                onChange={(v) => update({ bank_ms: Number(v) })}
              />
            </Row>
            <Row label="Lo que te queda">
              <Seg
                label="Lo que te queda en la bolsa"
                value={s.bank_hidden ? 'hidden' : 'visible'}
                options={[
                  ['visible', 'Se ve'],
                  ['hidden', '🤫 Oculto'],
                ]}
                onChange={(v) => update({ bank_hidden: v === 'hidden' })}
              />
            </Row>
            {s.bank_hidden && (
              <p className="muted small" data-testid="bank-hidden-help">
                Nadie ve cuánto le queda ni cuánto lleva pulsado: cada uno tiene que llevar la cuenta de cabeza. Si
                se te acaba la bolsa mientras pulsas, tu puja se corta ahí.
              </p>
            )}
            <p className="muted small">
              Cada ronda se subasta un premio de 1 a 3 ⭐. Gana quien más estrellas tenga; si hay empate, quien
              menos tiempo haya gastado.
            </p>
          </>
        )}
      </div>

      {g === 'blind' && (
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
            <button
              className={`chip chip-btn ${s.min_ms === 10000 && s.max_ms === 10000 && s.clock === 'fade' ? 'chip-on' : ''}`}
              onClick={() => update({ min_ms: 10000, max_ms: 10000, clock: 'fade', precision: 'ms', mode: 'classic' })}
            >
              🔟 Reto del 10
            </button>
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
            {(mode === 'king' || mode === 'turns' || mode === 'host') &&
              ' · quien elige puede poner cualquier tiempo dentro del rango'}
          </p>
          <Row label="Cronómetro">
            <Seg
              label="Cronómetro"
              value={s.clock}
              options={[
                ['hidden', 'Oculto'],
                ['fade', 'Se oculta a los 3 s'],
                ['visible', 'Visible'],
              ]}
              onChange={(v) => update({ clock: v as Settings['clock'] })}
            />
          </Row>
          <p className="muted small">
            {s.clock === 'hidden'
              ? 'Clásico: la pantalla se queda en gris y cuentas de cabeza.'
              : s.clock === 'fade'
                ? 'Ves los números correr y a los 3 segundos desaparecen (como el reto viral del 10).'
                : 'Ves el cronómetro todo el rato: gana quien lo pare más cerca.'}
          </p>
        </div>
      )}

      {g === 'guess' && <QuestionsEditor state={state} session={session} run={run} s={s} update={update} />}

      {(g === 'blind' || g === 'guess') && (
        <div className="card">
          <span className="label">Puntuación</span>
          {g === 'blind' && (
            <>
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
            </>
          )}
          {g === 'guess' && <p className="muted small">10, 8, 6, 5, 4, 3, 2 y 1 punto según lo cerca que te quedes.</p>}
          <Toggle
            label="Sin pasarse"
            hint={
              g === 'guess'
                ? 'Quien diga un número mayor que la respuesta queda detrás'
                : 'Quien se pasa del tiempo queda detrás de todos los que no se pasan'
            }
            on={s.no_over}
            onChange={(v) => update({ no_over: v })}
          />
          <Toggle
            label="Bonus ¡Clavado!"
            hint={
              g === 'guess'
                ? 'Si aciertas el número exacto: +3 puntos'
                : `Si lo clavas (error ≤ 1 %): +${s.scoring === 'position' ? 3 : 25} puntos`
            }
            on={s.bonus}
            onChange={(v) => update({ bonus: v })}
          />
        </div>
      )}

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

/** Origen de las preguntas y editor de preguntas propias (solo el anfitrión ve las respuestas) */
function QuestionsEditor({
  state,
  session,
  run,
  s,
  update,
}: Pick<PhaseProps, 'state' | 'session' | 'run'> & { s: Settings; update: (p: Partial<Settings>) => void }) {
  const [list, setList] = useState<CustomQuestion[]>(state.questions ?? []);
  const [q, setQ] = useState('');
  const [a, setA] = useState('');
  const [u, setU] = useState('');
  const pending = useRef(0);
  // Como en los ajustes: mientras hay cambios en vuelo, una respuesta antigua no pisa la lista
  useEffect(() => {
    if (pending.current === 0) setList(state.questions ?? []);
  }, [state.questions]);

  const save = (next: CustomQuestion[]) => {
    setList(next);
    pending.current++;
    queueChange(() => run(() => api.setQuestions(session, next))).finally(() => {
      pending.current--;
    });
  };
  const add = () => {
    // "3,49" o "3.49" → 3,49; "12.000" (miles) → 12000
    const t = a.trim();
    const n = Number(
      t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t,
    );
    if (!q.trim() || a.trim() === '' || !Number.isFinite(n)) return;
    save([...list, { q: q.trim(), a: n, u: u.trim() }]);
    setQ('');
    setA('');
    setU('');
  };

  return (
    <div className="card">
      <span className="label">Preguntas</span>
      <Row label="Cómo se responde">
        <Seg
          label="Cómo se responde"
          value={s.input ?? 'type'}
          options={[
            ['type', '⌨️ Escribiendo'],
            ['slider', '👁️ A ojo (barrita)'],
          ]}
          onChange={(v) => update({ input: v as Settings['input'] })}
        />
      </Row>
      {s.input === 'slider' && (
        <p className="muted small" data-testid="slider-help">
          A ojo: solo preguntas de cifras y cantidades (sin años). Arrastra hacia arriba para ir a miles, millones…
          y hacia abajo para números pequeños.
        </p>
      )}
      <Row label="De dónde salen">
        <Seg
          label="De dónde salen las preguntas"
          value={s.source}
          options={[
            ['years', 'Por categorías'],
            ['custom', 'Las mías'],
          ]}
          onChange={(v) => update({ source: v as Settings['source'] })}
        />
      </Row>
      {s.source === 'years' ? (
        <>
          <p className="muted small">
            {BANK_TOTAL} preguntas de fechas y cifras («¿En qué año cayó el Muro de Berlín?», «¿Cuántos huesos tiene
            el cuerpo?»). Elige las categorías; no se repiten en la partida.
          </p>
          <div className="cat-grid" role="group" aria-label="Categorías">
            <button
              className={`cat-btn ${s.cats.length === 0 ? 'is-on' : ''}`}
              aria-pressed={s.cats.length === 0}
              onClick={() => s.cats.length && update({ cats: [] })}
            >
              🎲 Todas <span className="muted small">{BANK_TOTAL}</span>
            </button>
            {BANK_CATS.map((c) => {
              const on = s.cats.includes(c.id);
              return (
                <button
                  key={c.id}
                  className={`cat-btn ${on ? 'is-on' : ''}`}
                  aria-pressed={on}
                  data-testid={`cat-${c.id}`}
                  onClick={() => {
                    const next = on ? s.cats.filter((x) => x !== c.id) : [...s.cats, c.id];
                    update({ cats: next.length === BANK_CATS.length ? [] : next });
                  }}
                >
                  {c.icon} {c.name} <span className="muted small">{c.count}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <p className="muted small">
            Escribe preguntas con respuesta numérica: precios, edades, distancias, «¿cuántas lentejas hay en el
            bote?»… Solo tú ves las respuestas. Se juega una ronda por pregunta (máx. {s.rounds}).
          </p>
          {list.length > 0 && (
            <ol className="q-list" data-testid="question-list">
              {list.map((x, i) => (
                <li key={i}>
                  <span className="q-text">{x.q}</span>
                  <b className="mono">
                    {Number(x.a).toLocaleString('es-ES')} {x.u}
                  </b>
                  <button
                    className="kick"
                    aria-label={`Quitar pregunta ${i + 1}`}
                    onClick={() => save(list.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ol>
          )}
          <input
            className="input"
            placeholder="¿Cuánto cuesta un kilo de turrón?"
            aria-label="Pregunta"
            value={q}
            maxLength={140}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="range-row">
            <input
              className="input"
              placeholder="Respuesta"
              aria-label="Respuesta"
              inputMode="decimal"
              value={a}
              onChange={(e) => setA(e.target.value.replace(/[^0-9.,-]/g, ''))}
            />
            <input
              className="input input-small"
              placeholder="€, años…"
              aria-label="Unidad"
              value={u}
              maxLength={12}
              onChange={(e) => setU(e.target.value)}
            />
          </div>
          <button className="btn btn-soft" onClick={add} disabled={!q.trim() || !a.trim() || list.length >= 30}>
            Añadir pregunta ({list.length}/30)
          </button>
        </>
      )}
    </div>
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

/** "Todas las categorías" o "🎬 Cine y series, 🎵 Música" */
function catsLabel(cats: string[] | undefined) {
  if (!cats || cats.length === 0) return `🎲 Todas las categorías`;
  return BANK_CATS.filter((c) => cats.includes(c.id))
    .map((c) => `${c.icon} ${c.name}`)
    .join(', ');
}
