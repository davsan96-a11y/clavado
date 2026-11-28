import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';

// Cada prueba cierra sus navegadores al acabar (el navegador se comparte entre pruebas)
const openContexts: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(openContexts.splice(0).map((c) => c.close().catch(() => {})));
});

export const SHOTS = 'screenshots';
fs.mkdirSync(SHOTS, { recursive: true });

const env = Object.fromEntries(
  fs
    .readFileSync('.env', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
);
const URL = env.VITE_SUPABASE_URL;
const KEY = env.VITE_SUPABASE_ANON_KEY;

/** Llama a una RPC directamente (para comprobar el servidor sin pasar por la interfaz) */
export async function rpc<T = any>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`${fn}: ${JSON.stringify(body)}`);
  return body as T;
}

export interface P {
  name: string;
  emoji: string;
  page: Page;
  ctx: BrowserContext;
  id?: string;
  secret?: string;
  /** Respuestas de clv_get_state vistas por este jugador */
  states: any[];
}

export async function newPlayer(
  browser: Browser,
  name: string,
  emoji: string,
  viewport = { width: 390, height: 844 },
): Promise<P> {
  const ctx = await browser.newContext({ viewport, isMobile: true, hasTouch: true, locale: 'es-ES' });
  openContexts.push(ctx);
  const page = await ctx.newPage();
  const p: P = { name, emoji, page, ctx, states: [] };
  page.on('response', async (r) => {
    if (r.url().includes('/rpc/clv_get_state') && r.ok()) {
      try {
        p.states.push(await r.json());
      } catch {
        /* respuesta cortada por recarga */
      }
    }
  });
  page.on('pageerror', (e) => console.log(`[${name}] pageerror`, e.message));
  return p;
}

export async function session(p: P) {
  const s = await p.page.evaluate(() => JSON.parse(localStorage.getItem('clv_session_v1') || 'null'));
  p.id = s.playerId;
  p.secret = s.secret;
  return s as { roomCode: string; playerId: string; secret: string };
}

export async function createRoom(host: P) {
  await host.page.goto('./');
  await host.page.getByRole('button', { name: 'Crear sala' }).click();
  await host.page.getByLabel('Tu nombre').fill(host.name);
  await host.page.getByRole('radio', { name: host.emoji, exact: true }).click();
  await host.page.getByRole('button', { name: 'Crear sala' }).click();
  const code = (await host.page.getByTestId('room-code').textContent())!.trim();
  expect(code).toMatch(/^[A-HJ-NPR-Z]{4}$/);
  await session(host);
  return code;
}

export async function joinRoom(p: P, code: string) {
  await p.page.goto(`./#/sala/${code}`);
  await p.page.getByLabel('Tu nombre').fill(p.name);
  await p.page.getByRole('radio', { name: p.emoji, exact: true }).click();
  await p.page.getByRole('button', { name: 'Entrar' }).click();
  await expect(p.page.locator('[data-phase]')).toBeVisible();
  await session(p);
}

/** Estado del servidor visto por un jugador */
export async function stateOf(p: P, code: string) {
  return rpc('clv_get_state', { p_code: code, p_player_id: p.id, p_secret: p.secret });
}

export async function setSettings(host: P, code: string, settings: Record<string, unknown>) {
  await rpc('clv_update_settings', { p_code: code, p_player_id: host.id, p_secret: host.secret, p_settings: settings });
}

export async function shot(p: P, name: string) {
  await p.page.waitForTimeout(400);
  await p.page.screenshot({ path: `${SHOTS}/${name}-${p.page.viewportSize()!.width}.png`, fullPage: true });
}

/**
 * Espera a la pantalla gris y toca pasados `delay` ms desde el 0 de ese móvil. El toque se lanza desde
 * dentro de la página en ese instante (sin la latencia de Playwright, que con 6 navegadores WebKit
 * llega a medio segundo), así se comprueba la medida de la app y no la velocidad del robot.
 * Devuelve lo medido y cuándo se tocó de verdad.
 */
export async function tapAfter(p: P, delay: number) {
  try {
    await expect(p.page.getByTestId('gray-screen')).toBeVisible({ timeout: 20000 });
  } catch (e) {
    // Diagnóstico: cuándo vio este móvil cada estado
    const log = p.states.slice(-12).map((s) => `${s.phase}:${s.round} v${s.version} now=${s.server_now} go=${s.go_at}`);
    console.log(`[${p.name}] sin pantalla gris. Últimos estados:\n  ${log.join('\n  ')}`);
    throw e;
  }
  const r = await p.page.evaluate(async (d) => {
    const w = window as any;
    while (!w.__clvDebug?.zeroPerf) await new Promise((x) => setTimeout(x, 5));
    const at = w.__clvDebug.zeroPerf + d;
    while (performance.now() < at - 20) await new Promise((x) => setTimeout(x, Math.min(15, at - 20 - performance.now())));
    while (performance.now() < at) {
      /* espera activa los últimos ms */
    }
    const el = document.querySelector('[data-testid="gray-screen"]')!;
    const ev = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true });
    const tappedAt = performance.now();
    el.dispatchEvent(ev);
    return { tappedAt, zeroPerf: w.__clvDebug.zeroPerf as number };
  }, delay);
  await expect(p.page.getByTestId('done-screen')).toBeVisible();
  // El 0 puede corregirse al tocar (móvil recién recargado): se compara con el 0 definitivo
  await p.page.waitForFunction(() => (window as any).__clvDebug?.elapsed !== undefined);
  const dbg = await p.page.evaluate(
    () => (window as any).__clvDebug as { elapsed: number; zeroEpoch: number; zeroPerf: number },
  );
  return { ...dbg, actual: r.tappedAt - dbg.zeroPerf };
}

export async function phaseOf(p: P) {
  return p.page.locator('[data-phase]').getAttribute('data-phase');
}

export async function waitPhase(players: P[], phase: string, timeout = 20000) {
  await Promise.all(players.map((p) => expect(p.page.locator(`[data-phase="${phase}"]`)).toBeVisible({ timeout })));
}
