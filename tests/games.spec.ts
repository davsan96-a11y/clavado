import { test, expect, type Page } from '@playwright/test';
import { createRoom, joinRoom, newPlayer, setSettings, shot, stateOf, waitPhase, type P } from './helpers';

/** Partidas en navegador de Reflejos, Reto del 10, Adivina el número y Subasta de segundos */

async function setup(browser: any, names: [string, string][], game: RegExp) {
  const host = await newPlayer(browser, names[0][0], names[0][1]);
  const code = await createRoom(host);
  const others: P[] = [];
  for (const [n, e] of names.slice(1)) {
    const p = await newPlayer(browser, n, e, { width: 375, height: 667 });
    await joinRoom(p, code);
    others.push(p);
  }
  await host.page.getByRole('radio', { name: game }).click();
  return { host, code, others, all: [host, ...others] };
}

/** Pulsa (pointerdown) en un elemento desde dentro de la página, en el instante `when(debug)` */
async function pressAt(page: Page, testId: string, type: 'pointerdown' | 'pointerup', delayFromZero: number | null) {
  return page.evaluate(
    async ({ testId, type, d }) => {
      const w = window as any;
      if (d !== null) {
        while (!w.__clvDebug?.zeroPerf) await new Promise((x) => setTimeout(x, 5));
        const at = w.__clvDebug.zeroPerf + d;
        while (performance.now() < at - 15) await new Promise((x) => setTimeout(x, 5));
        while (performance.now() < at) {
          /* espera activa */
        }
      }
      const el = document.querySelector(`[data-testid="${testId}"]`)!;
      const t = performance.now();
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true }));
      return t - (w.__clvDebug?.zeroPerf ?? 0);
    },
    { testId, type, d: delayFromZero },
  );
}

test('reflejos: verde al azar, salida en falso y el más rápido gana', async ({ browser }) => {
  const { host, code, others, all } = await setup(browser, [['Host', '🦊'], ['Ana', '🐷'], ['Bea', '🐥']], /Reflejos/);
  const [ana, bea] = others;
  await setSettings(host, code, { rounds: 3 });
  await expect(ana.page.getByTestId('settings-summary')).toContainText('Reflejos');
  await host.page.getByRole('button', { name: /^Empezar ·/ }).click();
  await waitPhase(all, 'target');
  await expect(ana.page.getByTestId('reflex-intro')).toBeVisible();
  await shot(ana, '60-reflejos-intro');
  for (const p of all) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await expect(bea.page.getByTestId('reflex-screen')).toHaveAttribute('data-green', '0', { timeout: 10000 });
  await shot(bea, '61-reflejos-rojo');
  // Bea se precipita
  await bea.page.getByTestId('reflex-screen').dispatchEvent('pointerdown', { bubbles: true });
  await expect(bea.page.getByText('¡Salida en falso!')).toBeVisible();
  // Ana a los 180 ms del verde, el anfitrión a los 320 ms (los toques esperan dentro de la página
  // desde antes del verde, para no depender de lo que tarde el robot)
  const taps = Promise.all([
    pressAt(ana.page, 'reflex-screen', 'pointerdown', 180),
    pressAt(host.page, 'reflex-screen', 'pointerdown', 320),
  ]);
  const [ta, th] = await taps;
  await waitPhase(all, 'results');
  await shot(ana, '63-reflejos-resultados');
  const s = await stateOf(host, code);
  const by = Object.fromEntries(s.round_results.map((r: any) => [r.player_id, r]));
  console.log('reflejos', JSON.stringify({ ta, th, ana: by[ana.id!].elapsed_ms, host: by[host.id!].elapsed_ms }));
  expect(by[ana.id!].rank).toBe(1);
  expect(Math.abs(by[ana.id!].elapsed_ms - ta)).toBeLessThanOrEqual(5);
  expect(Math.abs(by[host.id!].elapsed_ms - th)).toBeLessThanOrEqual(5);
  expect(by[bea.id!].status).toBe('early');
  await expect(bea.page.getByTestId('my-result')).toContainText('Salida en falso');
});

test('reto del 10: el cronómetro se ve y desaparece a los 3 s', async ({ browser }) => {
  const host = await newPlayer(browser, 'Host', '🦊');
  const code = await createRoom(host);
  await host.page.getByRole('button', { name: '🔟 Reto del 10' }).click();
  await expect(host.page.getByRole('radio', { name: 'Se oculta a los 3 s' })).toHaveAttribute('aria-checked', 'true');
  await expect(host.page.getByLabel('Mínimo en segundos')).toHaveValue('10');
  await host.page.getByRole('button', { name: /^Empezar ·/ }).click();
  await waitPhase([host], 'target');
  await expect(host.page.getByTestId('target-time')).toHaveAttribute('aria-label', '10 s');
  await host.page.getByRole('button', { name: 'Listo', exact: true }).click();
  const clock = host.page.getByTestId('live-clock');
  await expect(clock).toBeVisible({ timeout: 10000 });
  await expect(clock).toHaveText(/^00:0[12]\.\d{3}$/, { timeout: 3000 });
  await shot(host, '64-reto10-visible');
  await expect(clock).toHaveText('··:··.···', { timeout: 4000 });
  await shot(host, '65-reto10-oculto');
  await pressAt(host.page, 'gray-screen', 'pointerdown', 9800);
  await waitPhase([host], 'results');
  const s = await stateOf(host, code);
  expect(Math.abs(s.round_results[0].err_ms + 200)).toBeLessThanOrEqual(5);
});

test('adivina el número: años y preguntas propias', async ({ browser }) => {
  const { host, code, others, all } = await setup(browser, [['Host', '🦊'], ['Ana', '🐮']], /Adivina el número/);
  const [ana] = others;
  await host.page.getByTestId('cat-navidad').click();
  await host.page.getByTestId('cat-cine').click();
  await expect(ana.page.getByTestId('cats-summary')).toHaveText('🎬 Cine y series, 🎄 Navidad');
  await shot(host, '65-adivina-categorias');
  await host.page.getByTestId('cat-navidad').click();
  await host.page.getByTestId('cat-cine').click();
  await expect(ana.page.getByTestId('cats-summary')).toHaveText('🎲 Todas las categorías');
  await setSettings(host, code, { rounds: 3, cats: ['historia'] });
  await host.page.getByRole('button', { name: /^Empezar ·/ }).click();
  await waitPhase(all, 'counting');
  await expect(ana.page.getByTestId('question')).not.toBeEmpty();
  await shot(ana, '66-adivina-pregunta');
  await ana.page.getByLabel('Tu respuesta').fill('1.985');
  await ana.page.getByRole('button', { name: 'Enviar' }).click();
  await expect(ana.page.getByText(/Has dicho 1\.?985/)).toBeVisible();
  await host.page.getByLabel('Tu respuesta').fill('1900');
  await host.page.getByRole('button', { name: 'Enviar' }).click();
  await waitPhase(all, 'results');
  await shot(ana, '67-adivina-resultados');
  const s = await stateOf(host, code);
  await expect(ana.page.getByTestId('answer')).toContainText(Number(s.answer) >= 1000 && !s.unit ? String(s.answer) : Number(s.answer).toLocaleString('es-ES'));

  // Preguntas propias: la sala se reinicia y el anfitrión escribe dos
  await host.page.getByRole('button', { name: '⚙️ Opciones del anfitrión' }).click();
  await host.page.getByRole('button', { name: 'Volver a la sala de espera' }).click();
  await host.page.getByRole('dialog').getByRole('button', { name: 'Volver a empezar' }).click();
  await waitPhase(all, 'lobby');
  await host.page.getByRole('radio', { name: 'Las mías' }).click();
  await host.page.getByLabel('Pregunta', { exact: true }).fill('¿Cuánto cuesta una tableta de turrón?');
  await host.page.getByLabel('Respuesta', { exact: true }).fill('3,49');
  await host.page.getByLabel('Unidad', { exact: true }).fill('€');
  await host.page.getByRole('button', { name: /Añadir pregunta/ }).click();
  await host.page.getByLabel('Pregunta', { exact: true }).fill('¿Cuántos primos somos?');
  await host.page.getByLabel('Respuesta', { exact: true }).fill('14');
  await host.page.getByRole('button', { name: /Añadir pregunta/ }).click();
  await expect(host.page.getByTestId('question-list').locator('li')).toHaveCount(2);
  await expect(ana.page.getByText('Preguntas del anfitrión')).toBeVisible();
  await expect(ana.page.getByText('2 rondas')).toBeVisible();
  await shot(host, '68-adivina-mis-preguntas');
  await host.page.getByRole('button', { name: /^Empezar ·/ }).click();
  await waitPhase(all, 'counting');
  await expect(ana.page.getByTestId('question')).toHaveText('¿Cuánto cuesta una tableta de turrón?');
  await ana.page.getByLabel('Tu respuesta').fill('3,49');
  await ana.page.getByRole('button', { name: 'Enviar' }).click();
  await host.page.getByLabel('Tu respuesta').fill('5');
  await host.page.getByRole('button', { name: 'Enviar' }).click();
  await waitPhase(all, 'results');
  await expect(ana.page.getByTestId('my-result')).toContainText('¡CLAVADO!');
  await expect(ana.page.getByTestId('answer')).toHaveText('3,49 €');
});

test('subasta: pujas ocultas, todos pagan y el final las enseña', async ({ browser }) => {
  const { host, code, others, all } = await setup(browser, [['Host', '🦊'], ['Ana', '🐰'], ['Bea', '🐶']], /Subasta/);
  const [ana, bea] = others;
  await host.page.getByRole('radio', { name: '30 s' }).click();
  await setSettings(host, code, { rounds: 3 });
  await host.page.getByRole('button', { name: /^Empezar ·/ }).click();
  await waitPhase(all, 'target');
  await expect(ana.page.getByTestId('prize')).toHaveText(/^⭐{1,3}$/);
  await expect(ana.page.getByTestId('bank-left')).toHaveAttribute('aria-label', '30 s');
  await shot(ana, '70-subasta-premio');
  for (const p of all) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await waitPhase(all, 'counting');
  // Host y Ana ponen el dedo antes del 0; Bea no
  await pressAt(host.page, 'hold-button', 'pointerdown', null);
  await pressAt(ana.page, 'hold-button', 'pointerdown', null);
  await shot(ana, '71-subasta-pulsando');
  const [th, ta] = await Promise.all([
    pressAt(host.page, 'hold-button', 'pointerup', 1500),
    pressAt(ana.page, 'hold-button', 'pointerup', 2600),
  ]);
  await waitPhase(all, 'results');
  await shot(bea, '72-subasta-resultado');
  await expect(bea.page.getByTestId('auction-winner')).toContainText('Ana se lleva');
  await expect(bea.page.getByTestId('my-result')).toContainText('No pujaste');
  // Ana ve su puja y lo que le queda; nadie ve la de los demás
  const sa = await stateOf(ana, code);
  const mine = sa.round_results.find((r: any) => r.player_id === ana.id);
  expect(Math.abs(mine.elapsed_ms - ta)).toBeLessThanOrEqual(5);
  expect(sa.round_results.find((r: any) => r.player_id === host.id).elapsed_ms).toBeUndefined();
  expect(Math.abs(sa.my_bank_left - (30000 - mine.elapsed_ms))).toBeLessThanOrEqual(1);
  // Terminar ya y ver el final con todas las pujas
  await host.page.getByRole('button', { name: '⚙️ Opciones del anfitrión' }).click();
  await host.page.getByRole('button', { name: 'Terminar y ver resultados' }).click();
  await host.page.getByRole('dialog').getByRole('button', { name: 'Terminar' }).click();
  await waitPhase(all, 'final');
  await shot(bea, '73-subasta-final');
  const f = await stateOf(bea, code);
  const sc = Object.fromEntries(f.scores.map((x: any) => [x.player_id, x]));
  expect(Math.abs(sc[host.id!].spent - th)).toBeLessThanOrEqual(5);
  expect(sc[bea.id!].spent).toBe(0);
  await expect(bea.page.getByText('Todas las pujas')).toBeVisible();
});

test('a ojo: barrita que sube a millones y baja a unidades', async ({ browser }) => {
  const { host, code, others, all } = await setup(browser, [['Host', '🦊'], ['Ana', '🐷']], /Adivina el número/);
  const [ana] = others;
  await host.page.getByRole('radio', { name: /A ojo \(barrita\)/ }).click();
  await expect(host.page.getByTestId('slider-help')).toBeVisible();
  await expect(ana.page.getByTestId('settings-summary')).toContainText('👁️ A ojo');
  await setSettings(host, code, { rounds: 3 });
  await host.page.getByRole('button', { name: /^Empezar · Adivina el número/ }).click();
  await waitPhase(all, 'counting');
  const q = await ana.page.getByTestId('question').textContent();
  expect(q).not.toMatch(/^¿En qué año/);
  const pad = ana.page.getByTestId('slider');
  const val = async () => Number(await pad.getAttribute('aria-valuenow'));
  expect(await val()).toBe(100);
  const box = (await pad.boundingBox())!;
  const x = box.x + box.width / 2;
  // Subir 4 tramos de 70 px: ×10.000 → 1 millón
  await ana.page.mouse.move(x, box.y + box.height - 10);
  await ana.page.mouse.down();
  await ana.page.mouse.move(x, box.y + box.height - 10 - 280, { steps: 10 });
  await ana.page.mouse.up();
  expect(await val()).toBe(1000000);
  await expect(ana.page.getByTestId('est-value')).toContainText('1 millón');
  await shot(ana, '68-a-ojo-barrita');
  // Bajar: más pequeño
  await ana.page.mouse.move(x, box.y + 10);
  await ana.page.mouse.down();
  await ana.page.mouse.move(x, box.y + 10 + 140, { steps: 10 });
  await ana.page.mouse.up();
  expect(await val()).toBe(10000);
  await ana.page.getByRole('button', { name: 'Un poco más' }).click();
  expect(await val()).toBe(10100);
  await ana.page.getByRole('button', { name: /^Enviar/ }).click();
  await expect(ana.page.getByText('Has dicho 10.100', { exact: false })).toBeVisible();
  await host.page.getByRole('button', { name: /^Enviar/ }).click();
  await waitPhase(all, 'results');
  const s = await stateOf(host, code);
  const mine = s.round_results.find((r: any) => r.player_id === ana.id);
  expect(Number(mine.answer)).toBe(10100);
  await shot(ana, '69-a-ojo-resultados');
});

test('subasta con bolsa oculta: nadie ve lo que le queda', async ({ browser }) => {
  const { host, code, others, all } = await setup(browser, [['Host', '🦊'], ['Ana', '🐰']], /Subasta/);
  const [ana] = others;
  await host.page.getByRole('radio', { name: '🤫 Oculto' }).click();
  await expect(host.page.getByTestId('bank-hidden-help')).toBeVisible();
  await expect(ana.page.getByTestId('settings-summary')).toContainText('Bolsa oculta');
  await setSettings(host, code, { rounds: 3, bank_ms: 30000 });
  await host.page.getByRole('button', { name: /^Empezar ·/ }).click();
  await waitPhase(all, 'target');
  await expect(ana.page.getByTestId('bank-hidden')).toBeVisible();
  await expect(ana.page.getByTestId('bank-left')).toHaveCount(0);
  for (const p of all) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await waitPhase(all, 'counting');
  await pressAt(ana.page, 'hold-button', 'pointerdown', null);
  await expect(ana.page.getByTestId('auction-hidden')).toBeVisible();
  await expect(ana.page.getByText(/Te quedan/)).toHaveCount(0);
  await shot(ana, '74-subasta-oculta');
  await pressAt(ana.page, 'hold-button', 'pointerup', 1200);
  await waitPhase(all, 'results');
  await expect(ana.page.getByText('Lo que te queda, de cabeza')).toBeVisible();
  await expect(ana.page.getByText(/en la bolsa/)).toHaveCount(0);
});
