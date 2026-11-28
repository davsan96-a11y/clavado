# Informe de pruebas · ¡Clavado!

Ejecutado el 28/11/2026 contra Supabase `chispa` real. `npm run test:e2e` → **19 de 19 pasan**
(Chromium + WebKit, el motor de Safari/iPhone). Tras añadir los juegos nuevos: **31 de 31**.

## Reglas del servidor (`tests/api.spec.ts`, 9 pruebas)
- Ajustes fuera de rango o inválidos se corrigen (rondas 3–20, tiempos 0,05 s–5 min, máx ≥ mín).
- Puntos por puesto con empates (1, 2, 2), bonus ¡Clavado! (+3), nulo y "no paró" con 0 puntos.
- Durante la cuenta nadie recibe tiempos ajenos (ni `round_results` ni los números en la respuesta).
- Enviar tarde no cambia nada; "Siguiente ronda" con doble toque simultáneo avanza una sola vez.
- Por precisión + sin pasarse: 2010 ms sobre 2000 → detrás y 0 puntos; 1990 ms → 100 + 25.
- Todos a la vez: no se puede enviar antes del 0; Listo idempotente; "Empezar ya"; 0 a +3,5 s;
  plazo = 0 + objetivo × 3 + 10 s.
- Eliminación: caen los empatados en el último puesto; si caerían todos, no cae nadie; quien entra tarde
  mira; ranking por aguante.
- Rey del tiempo (elige el ganador; otros no pueden; se limita al rango) y por turnos (orden de llegada;
  expulsar a quien elige → tiempo al azar).
- Escalera: tiempos crecientes y redondeados a décimas.
- PIN: recuperar jugador y anfitrión; bloqueo tras 5 fallos (incluso con el PIN bueno).
- Las tablas `clv_*` no se pueden leer con la clave pública ni llamar a funciones internas.

## Partida completa (`tests/game.spec.ts`)
1 anfitrión + 5 jugadores en navegadores separados, móviles de 390×844 y 375×667:
- Ajustes desde la interfaz (rango, milésimas, rondas con el botón "−" pulsado rápido, tema Navidad) y
  los jugadores ven el resumen.
- **El 0 cae a la vez en los 6 móviles, incluido el que recarga: diferencia máxima < 80 ms**
  (medido: 4–10 ms en todas las ejecuciones).
- **Lo medido coincide con el instante real del toque al milisegundo (±5 ms)**.
- Un jugador recarga en plena pantalla gris: vuelve al gris y su tiempo se mide desde el 0 real.
- "Empezar ya" con alguien sin pulsar Listo; cerrar la ronda con alguien sin parar → "No paró".
- Puntos de cada puesto contra cálculo manual; la tarjeta de cada uno coincide con el servidor;
  totales del final = suma de las rondas; premios visibles; "Jugar otra vez" vuelve a la sala.

## Modos (`tests/modes.spec.ts`)
- **A su ritmo**: toca para empezar y parar; recarga a mitad y sigue contando desde su inicio;
  un toque real con ratón mide 1,5 s ± 0,3 s.
- **Rey del tiempo**: el ganador ve el selector, los demás "Ana está eligiendo…"; atajos y +/−
  limitados al rango; el resto ve "🐻 Ana ha elegido: 2,9 s".
- **Eliminación**: cae el peor; el eliminado ve "Están contando…" y nunca el gris; final "¡Último en pie!".
- **Nulo** al cambiar de app; **llegar tarde** (mira esta ronda, juega la siguiente); **recuperar** a un
  jugador en otro navegador con el PIN del anfitrión.

## Juegos nuevos (`tests/games-api.spec.ts` y `tests/games.spec.ts`)
- **Reflejos**: el verde llega entre 2,5 y 6 s; salida en falso aceptada y última; la reacción medida
  coincide con el toque real (180 → 180 ms, 320 → 320 ms) en Chromium y Safari.
- **Reto del 10**: el cronómetro corre visible y a los 3 s pasa a `··:··.···`; parar a 9,8 s da −0,200 s.
- **Adivina el número**: la respuesta no viaja antes de tiempo; años sin repetir; *sin pasarse*; preguntas
  propias con decimales y unidad («3,49 €» exacto = ¡Clavado!); solo el anfitrión ve las respuestas;
  rondas = número de preguntas.
- **Subasta**: gana quien más aguanta; empate arriba = nadie; puja limitada a la bolsa; los demás no ven
  tu puja hasta el final; el final enseña todo lo gastado.
- Fallo encontrado y corregido: al añadir dos preguntas seguidas, una respuesta antigua del servidor
  vaciaba la lista y la segunda pisaba a la primera (mismo arreglo que en los ajustes).

## Carga en tiempo real (`node scripts/stress.mjs 30 3`)
30 clientes independientes, cada uno con su WebSocket, 3 rondas "todos a la vez":
- Margen antes del 0: **el móvil más lento se entera ≥ 3,19 s antes** (de 3,5 s) → todos ven el 3-2-1.
- Resultados en todos los móviles: **< 0,2 s** tras el último toque.
- 0 errores de RPC, 0 errores de canal, 30 de 30 en la pantalla final.

## Fallos encontrados y corregidos
- Al pulsar "−" rondas varias veces rápido, una respuesta antigua del servidor pisaba el valor (quedaba
  4 en vez de 3). Ahora los cambios van en fila y no se pisan mientras hay cambios en vuelo.
- En Safari, recargar la página en plena cuenta avisaba de "segundo plano" e intentaba marcar el intento
  como nulo. Ahora `pagehide`/`beforeunload` distinguen recargar de cambiar de app.
- Quien recargaba en plena pantalla gris fijaba el 0 con una estimación aproximada del reloj (antes de
  terminar la medida buena): su tiempo salía ~120 ms desviado. Ahora, si el 0 se fijó sin medida buena,
  se recalcula con ella al tocar (el instante del toque ya está guardado). Diferencia: 120 ms → 4–10 ms.
- La prueba de puntos no contemplaba empates (el servidor sí): ahora calcula puestos de competición.
- La prueba medía la latencia de Playwright (hasta 0,5 s con 6 WebKit) en vez de la app: el toque se
  lanza ahora desde dentro de la página y se compara con el instante real.

## Pendiente de vigilar
- Una vez (de ~20 ejecuciones de la partida completa) un móvil recibió la cuenta atrás de la ronda 3 con
  más de 15 s de retraso y le salió directamente "Se acabó el tiempo". No se ha vuelto a reproducir en
  12 ejecuciones más; la prueba ahora imprime los últimos estados de ese móvil si vuelve a pasar. Si pasara
  de verdad en una partida, el anfitrión puede cerrar la ronda y seguir.

## Lo que no se puede probar aquí
- Móviles físicos distintos (relojes distintos): el desfase se mide contra el servidor; en el mismo
  ordenador todos comparten reloj, así que la sincronización entre dispositivos reales solo se comprobó
  por cálculo (la medida de cada móvil no depende de ella, solo el instante del 0).
- Sonido y vibración (los navegadores automáticos no los reproducen).
