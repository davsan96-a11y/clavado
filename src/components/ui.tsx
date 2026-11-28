import { Component, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import QRCode from 'qrcode';
import { navigate, roomUrl } from '../lib/router';
import type { Player } from '../lib/types';

// ───────── Toasts + confirmaciones ─────────

interface ConfirmOpts {
  title: string;
  body?: string;
  ok: string;
  danger?: boolean;
}

interface UiCtx {
  toast: (msg: string, kind?: 'error' | 'info') => void;
  confirm: (o: ConfirmOpts) => Promise<boolean>;
}

const Ctx = createContext<UiCtx>({ toast: () => {}, confirm: async () => false });
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: string }[]>([]);
  const [dlg, setDlg] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const idRef = useRef(0);

  const toast = useCallback((msg: string, kind: 'error' | 'info' = 'error') => {
    const id = ++idRef.current;
    setToasts((t) => [...t.filter((x) => x.msg !== msg), { id, msg, kind }].slice(-3));
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'info' ? 1600 : 3800);
  }, []);

  const confirm = useCallback(
    (o: ConfirmOpts) => new Promise<boolean>((resolve) => setDlg({ ...o, resolve })),
    [],
  );

  const close = (v: boolean) => {
    dlg?.resolve(v);
    setDlg(null);
  };

  return (
    <Ctx.Provider value={{ toast, confirm }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            {t.msg}
          </div>
        ))}
      </div>
      {dlg && (
        <div className="modal-back" onClick={() => close(false)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">{dlg.title}</h3>
            {dlg.body && <p className="modal-body">{dlg.body}</p>}
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => close(false)}>
                Cancelar
              </button>
              <button className={`btn ${dlg.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => close(true)}>
                {dlg.ok}
              </button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

// ───────── Error boundary ─────────

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.error(err);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page center-page">
        <div className="big-emoji">⏱️</div>
        <h1 className="title">¡Ups! Algo se ha roto</h1>
        <p className="muted">No pasa nada: recarga y vuelves a tu partida.</p>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>
          Recargar
        </button>
      </div>
    );
  }
}

// ───────── Piezas visuales ─────────

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className={`logo ${small ? 'logo-small' : ''}`}>
      <span className="logo-mark" aria-hidden="true">
        <span className="logo-hand" />
      </span>
      <span className="logo-text">¡Clavado!</span>
    </div>
  );
}

/** Copos de nieve del tema Navidad (solo decoración, nunca en la pantalla gris) */
export function Snow() {
  const flakes = Array.from({ length: 18 }, (_, i) => i);
  return (
    <div className="snow" aria-hidden="true">
      {flakes.map((i) => (
        <span
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            animationDelay: `${(i * 1.7) % 9}s`,
            animationDuration: `${9 + ((i * 3) % 7)}s`,
            fontSize: `${10 + ((i * 5) % 10)}px`,
          }}
        >
          ❄
        </span>
      ))}
    </div>
  );
}

export function QrCode({ code, className }: { code: string; className?: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    QRCode.toString(roomUrl(code), {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#111318', light: '#FFFFFF' },
    })
      .then(setSvg)
      .catch(() => setSvg(''));
  }, [code]);
  return <div className={className} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function HostBar({ children, label, pin }: { children: ReactNode; label?: ReactNode; pin?: string }) {
  return (
    <div className="hostbar">
      <div className="hostbar-head">
        <span>
          ANFITRIÓN{pin && <span className="hostbar-pin"> · PIN {pin}</span>}
        </span>
        {label && <span>{label}</span>}
      </div>
      {children}
    </div>
  );
}

/**
 * Botón principal del anfitrión. Se desactiva mientras la acción está en curso y durante un
 * instante al aparecer, para que un doble toque no dispare la acción de la pantalla siguiente.
 */
export function HostButton({
  onClick,
  children,
  disabled,
  variant = 'primary',
}: {
  onClick: () => Promise<unknown> | void;
  children: ReactNode;
  disabled?: boolean;
  variant?: 'primary' | 'ghost';
}) {
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setReady(true), 600);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <button
      className={`btn ${variant === 'primary' ? 'btn-primary' : 'btn-ghost'}`}
      disabled={disabled || busy || !ready}
      onClick={async () => {
        if (busy) return;
        setBusy(true);
        try {
          await onClick();
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
    </button>
  );
}

export function ExitLink() {
  return (
    <button className="link muted-link" onClick={() => navigate('')}>
      ‹ Salir al menú
    </button>
  );
}

export function OfflineBanner({ show }: { show: boolean }) {
  if (!show) return null;
  return <div className="offline">Sin conexión, reintentando…</div>;
}

export function PlayerChip({
  p,
  me,
  state,
}: {
  p: Pick<Player, 'id' | 'name' | 'emoji'>;
  me?: string;
  state?: 'on' | 'off' | 'out';
}) {
  return (
    <span className={`chip ${state ? `chip-${state}` : ''} ${p.id === me ? 'chip-me' : ''}`}>
      <span className="chip-emoji">{p.emoji}</span>
      <span className="chip-name">{p.name}</span>
    </span>
  );
}

export function joinNames(names: string[]) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

/** Segundos que faltan para un instante del servidor (se refresca solo) */
export function useSecondsLeft(deadline: number | null | undefined, now: () => number) {
  const [left, setLeft] = useState(() => (deadline ? Math.max(0, Math.ceil((deadline - now()) / 1000)) : 0));
  useEffect(() => {
    if (!deadline) return;
    const upd = () => setLeft(Math.max(0, Math.ceil((deadline - now()) / 1000)));
    upd();
    const t = window.setInterval(upd, 250);
    return () => window.clearInterval(t);
  }, [deadline, now]);
  return left;
}
