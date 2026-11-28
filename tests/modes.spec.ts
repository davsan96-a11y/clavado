import { test, expect } from '@playwright/test';
import {
  createRoom,
  joinRoom,
  newPlayer,
  rpc,
  setSettings,
  shot,
  stateOf,
  tapAfter,
  waitPhase,
} from './helpers';

test('cada uno a su ritmo: toca para empezar y parar; recarga a mitad', async ({ browser }) => {
  const host = await newPlayer(browser, 'Host', '🦊');
  const code = await createRoom(host);
  const ana = await newPlayer(browser, 'Ana', '🐻', { width: 375, height: 667 });
  const bea = await newPlayer(browser, 'Bea', '🐼');
  await joinRoom(ana, code);
  await joinRoom(bea, code);
  await setSettings(host, code, { start: 'solo', rounds: 3, min_ms: 1500, max_ms: 1500 });
  await expect(ana.page.getByText('Cada uno a su ritmo')).toBeVisible();
  await host.page.getByRole('button', { name: 'Empezar partida' }).click();
  const all = [host, ana, bea];
  await waitPhase(all, 'counting');
  await expect(ana.page.getByTestId('start-zone')).toBeVisible();
  await expect(ana.page.getByTestId('target-time')).toHaveAttribute('aria-label', '1,5 s');
  await shot(ana, '20-solo-empezar');

  // Ana empieza ya; Bea empieza más tarde y recarga a mitad
  await ana.page.getByTestId('start-zone').dispatchEvent('pointerdown', { bubbles: true });
  const a = await tapAfter(ana, 1400);
  await expect(ana.page.getByText('Espera a los demás')).toBeVisible();
  await shot(ana, '21-solo-esperando');
  await bea.page.waitForTimeout(800);
  await bea.page.getByTestId('start-zone').dispatchEvent('pointerdown', { bubbles: true });
  const beaStart = await bea.page.evaluate(() => Date.now());
  await bea.page.waitForTimeout(500);
  await bea.page.reload();
  await expect(bea.page.getByTestId('gray-screen')).toBeVisible();
  // Tras recargar, se sigue contando desde el toque de inicio
  await bea.page.waitForFunction((s) => Date.now() - s >= 1600, beaStart);
  await bea.page.getByTestId('gray-screen').dispatchEvent('pointerdown', { bubbles: true });
  const b = await bea.page.evaluate(() => (window as any).__clvDebug.elapsed as number);
  expect(b).toBeGreaterThanOrEqual(1580);
  expect(b).toBeLessThan(1800);
  expect(a.elapsed).toBeGreaterThanOrEqual(1400);
  expect(a.elapsed).toBeLessThan(1520);

  // Toque "de verdad" (ratón) para cubrir el camino real de entrada
  await host.page.getByTestId('start-zone').click();
  await expect(host.page.getByTestId('gray-screen')).toBeVisible();
  await host.page.waitForTimeout(1500);
  await host.page.getByTestId('gray-screen').click();
  await waitPhase(all, 'results');
  const s = await stateOf(host, code);
  const hostRes = s.round_results.find((r: any) => r.player_id === host.id);
  expect(hostRes.elapsed_ms).toBeGreaterThanOrEqual(1500);
  expect(hostRes.elapsed_ms).toBeLessThan(1800);
  await shot(bea, '22-solo-resultados');
});

test('rey del tiempo: el ganador elige el siguiente tiempo', async ({ browser }) => {
  const host = await newPlayer(browser, 'Host', '🦊');
  const code = await createRoom(host);
  const ana = await newPlayer(browser, 'Ana', '🐻');
  const bea = await newPlayer(browser, 'Bea', '🐼', { width: 375, height: 667 });
  await joinRoom(ana, code);
  await joinRoom(bea, code);
  await host.page.getByRole('radio', { name: /Rey del tiempo/ }).click();
  await setSettings(host, code, { min_ms: 1000, max_ms: 3000, rounds: 3 });
  await expect(bea.page.getByText('Rey del tiempo')).toBeVisible();
  await host.page.getByRole('button', { name: 'Empezar partida' }).click();
  const all = [host, ana, bea];
  await waitPhase(all, 'target');
  const t = (await stateOf(host, code)).target_ms as number;
  for (const p of all) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await Promise.all([tapAfter(host, t + 500), tapAfter(ana, t + 10), tapAfter(bea, t - 700)]);
  await waitPhase(all, 'results');
  await host.page.getByRole('button', { name: 'Siguiente ronda' }).click();
  await waitPhase(all, 'choosing');

  await expect(ana.page.getByText('¡Eliges tú el tiempo!')).toBeVisible();
  await expect(bea.page.getByText('Ana está eligiendo el tiempo…')).toBeVisible();
  await shot(ana, '30-rey-elige');
  await shot(bea, '31-rey-esperando');
  // Selector: atajo 00:02.500 y luego +1 s queda limitado al máximo (3 s)
  await ana.page.getByRole('button', { name: '00:02.500' }).click();
  await ana.page.getByRole('button', { name: 'Más seg' }).click();
  await expect(ana.page.getByLabel('seg', { exact: true })).toHaveValue('03');
  await expect(ana.page.getByLabel('milésimas', { exact: true })).toHaveValue('000');
  await ana.page.getByRole('button', { name: 'Menos milésimas' }).click();
  await ana.page.getByRole('button', { name: 'Elegir este tiempo' }).click();
  await waitPhase(all, 'target');
  await expect(bea.page.getByText('🐻 Ana ha elegido:')).toBeVisible();
  await expect(bea.page.getByTestId('target-time')).toHaveAttribute('aria-label', '2,9 s');
  await shot(bea, '32-rey-elegido');
});

test('eliminación: cae el peor hasta que queda uno; quien cae mira', async ({ browser }) => {
  const host = await newPlayer(browser, 'Host', '🦊');
  const code = await createRoom(host);
  const ana = await newPlayer(browser, 'Ana', '🐻');
  const bea = await newPlayer(browser, 'Bea', '🐼');
  await joinRoom(ana, code);
  await joinRoom(bea, code);
  await host.page.getByRole('radio', { name: /Eliminación/ }).click();
  await setSettings(host, code, { min_ms: 1000, max_ms: 1000, start: 'together' });
  await host.page.getByRole('button', { name: 'Empezar partida' }).click();
  const all = [host, ana, bea];
  await waitPhase(all, 'target');
  await expect(host.page.getByText('Ronda 1 · quedan 3')).toBeVisible();
  for (const p of all) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await Promise.all([tapAfter(host, 1000), tapAfter(ana, 1100), tapAfter(bea, 1900)]);
  await waitPhase(all, 'results');
  await expect(ana.page.getByTestId('eliminated')).toContainText('Bea queda eliminado');
  await shot(bea, '40-eliminado');

  await host.page.getByRole('button', { name: 'Siguiente ronda' }).click();
  await waitPhase(all, 'target');
  await expect(bea.page.getByText('Esta ronda la miras')).toBeVisible();
  for (const p of [host, ana]) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  // Bea, eliminada, ve "Están contando…" y nunca la pantalla gris
  await Promise.all([
    tapAfter(host, 1300),
    tapAfter(ana, 1020),
    expect(bea.page.getByText('Están contando…')).toBeVisible({ timeout: 10000 }),
  ]);
  await expect(bea.page.getByTestId('gray-screen')).toHaveCount(0);
  await waitPhase(all, 'results');
  await expect(host.page.getByRole('button', { name: 'Ver resultados finales' })).toBeVisible();
  await host.page.getByRole('button', { name: 'Ver resultados finales' }).click();
  await waitPhase(all, 'final');
  await expect(bea.page.getByRole('heading', { name: '¡Último en pie!' })).toBeVisible();
  const f = await stateOf(host, code);
  expect(f.scores.map((s: any) => s.name)).toEqual(['Ana', 'Host', 'Bea']);
  await shot(bea, '41-eliminacion-final');
});

test('intento nulo al salir de la app; llegar tarde; recuperar jugador con PIN', async ({ browser }) => {
  const host = await newPlayer(browser, 'Host', '🦊');
  const code = await createRoom(host);
  const ana = await newPlayer(browser, 'Ana', '🐻');
  await joinRoom(ana, code);
  await setSettings(host, code, { min_ms: 1500, max_ms: 1500, rounds: 3 });
  await host.page.getByRole('button', { name: 'Empezar partida' }).click();
  await waitPhase([host, ana], 'target');

  // Llega alguien con la ronda empezada: mira esta y juega la siguiente
  const late = await newPlayer(browser, 'Tarde', '🐸');
  await joinRoom(late, code);
  await expect(late.page.getByText('Esta ronda la miras; juegas en la siguiente.')).toBeVisible();

  for (const p of [host, ana]) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await expect(ana.page.getByTestId('gray-screen')).toBeVisible({ timeout: 10000 });
  // Ana cambia de app en plena cuenta → nulo
  await ana.page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(ana.page.getByText('Intento nulo')).toBeVisible();
  await shot(ana, '50-nulo');
  await ana.page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });
  await tapAfter(host, 1500);
  await waitPhase([host, ana, late], 'results');
  await expect(ana.page.getByTestId('my-result')).toContainText('Nulo');

  // Ana pierde la sesión (otro navegador) y vuelve con el PIN del anfitrión
  const pin = (await stateOf(host, code)).host_pin;
  const ana2 = await newPlayer(browser, 'Ana', '🐻');
  await ana2.page.goto(`./#/volver/${code}`);
  await ana2.page.getByLabel('Tu nombre en la partida').fill('ana');
  await ana2.page.getByLabel('PIN del anfitrión').fill(pin);
  await ana2.page.getByRole('button', { name: 'Volver a la partida' }).click();
  await expect(ana2.page.locator('[data-phase="results"]')).toBeVisible();
  await expect(ana2.page.getByTestId('my-result')).toContainText('Nulo');

  await host.page.getByRole('button', { name: 'Siguiente ronda' }).click();
  await waitPhase([host, ana2, late], 'target');
  const s = await stateOf(host, code);
  expect(s.participant_ids).toHaveLength(3);
  await expect(late.page.getByRole('button', { name: 'Listo', exact: true })).toBeVisible();
});
