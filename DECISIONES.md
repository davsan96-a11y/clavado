# Decisiones de diseño · ¡Clavado!

Lo que la especificación ([`../01_SPEC_APP_CLAVADO.md`](../01_SPEC_APP_CLAVADO.md)) dejaba abierto o se
ajustó al construir. Las pruebas que lo respaldan están en [`PRUEBAS.md`](PRUEBAS.md).

## Medición del tiempo
- **Se mide en el móvil**, nunca en el servidor: `event.timeStamp` del `pointerdown` (no `click`, que llega
  ~100 ms tarde en móvil) menos el instante del 0, ambos en el reloj de `performance.now()`. Si un navegador
  da un `timeStamp` con otra base (diferencia > 1 s con `performance.now()`), se usa `performance.now()`.
- **El 0 es teórico**: `go_at` del servidor pasado al reloj local, no el fotograma en que se pinta el gris.
  Así el 0 cae a la vez en todos los móviles aunque uno pinte un fotograma tarde, y si alguien recarga en
  plena pantalla gris sigue contando desde el 0 real (probado).
- **Reloj del servidor**: 5 llamadas a `clv_now()` al entrar y 3 antes de cada cuenta atrás; se usa la de
  menor ida y vuelta. Una medida nueva solo sustituye a la anterior si su ida y vuelta no es > 1,5 × la
  mejor (red móvil irregular). Hasta el 0 el bucle de la cuenta atrás recalcula el 0 por si mejora la medida;
  en el 0 se congela.
- **Margen de 3,5 s** entre "todos listos" y el 0: con 30 móviles el más lento se entera ≥ 3,19 s antes,
  así que todos ven el 3-2-1 completo.
- **A su ritmo**: el inicio se guarda en `localStorage` como hora epoch; tras recargar se sigue contando con
  `Date.now()`.
- **Toques**: solo cuenta el primero; los del 3-2-1 no hacen nada; el gris tiene `touch-action: none` y sin
  menú contextual (pulsación larga).
- **Nulo**: si la página pasa a `hidden` con el gris en pantalla. Cuenta como último, igual que "no paró".
- **Envío con reintento**: si falla la red al enviar el tiempo, se reintenta cada 3 s hasta que el
  servidor lo tenga (el servidor ignora repetidos).
- No se enseña tu tiempo al tocar ("¡Hecho! Espera a los demás"): se revela con el ranking, como pedía la
  idea original.

## Reglas
- **¡Clavado!** = error ≤ 1 % del objetivo, mín. 20 ms y máx. 250 ms (con 15 s, ±150 ms; con 90 ms, ±20 ms).
- **Empates**: mismo puesto y mismos puntos (1, 2, 2, 4). Los que no paran / nulos empatan entre sí al final.
- **Por precisión**: `round(100 × (1 − error/objetivo))`, mínimo 0; bonus +25. Por puesto: bonus +3.
- **Sin pasarse**: quien se pasa va detrás de todos los que no se pasan; por puesto sigue cogiendo puntos de
  su puesto, por precisión saca 0. Pasarse nunca es "¡Clavado!".
- **Eliminación**: cae el último puesto (todos los empatados). Si caerían todos (p. ej. nadie para), no cae
  nadie. Quien entra tarde a una eliminación empezada mira hasta el final (`eliminated_round = 0`).
  Ranking final: quien aguantó más, y luego puntos. Tope de 40 rondas.
- **Rey del tiempo**: elige el 1º de la ronda anterior (si hay empate, uno al azar). Si nadie paró, sale al azar.
- **Por turnos**: por orden de llegada entre los que siguen en juego.
- **Quien elige** puede poner cualquier tiempo dentro del rango de la sala (no se redondea a la precisión);
  30 s para elegir o sale al azar. El anfitrión puede elegir en su lugar ("Elegir yo el tiempo").
- **Escalera**: el rango se divide en tantos tramos como rondas y cada ronda sale al azar dentro de su tramo.
- **Llegar tarde**: entra en la sala en cualquier fase y juega desde la ronda siguiente. Los intentos de
  una ronda se crean al fijar el objetivo, con los jugadores que hay en ese momento.
- **Mínimo 1 jugador** para empezar (sirve para practicar).
- **Terminar ya**: la ronda a medias se descarta.

## Varios juegos en la misma app (`settings.game`)
- Los 4 juegos comparten sala, rondas, ranking, eliminación y final; cada uno solo cambia lo que pasa
  dentro de la ronda. Las opciones que no aplican a un juego se ignoran al usarlas (no se borran), así al
  volver al juego anterior siguen como estaban.
- **Reto del 10**: no es un juego aparte sino ¡Clavado! con `clock = fade` (los números se ven 3 s y se
  ocultan) o `visible`. El botón 🔟 pone 10 s exactos, milésimas y modo clásico.
- **Reflejos**: el verde llega entre 2,5 y 6 s después de que todos pulsen Listo (`go_at` al azar en el
  servidor). Se mide desde el instante teórico del verde, igual que el 0 de ¡Clavado!. Tocar antes =
  `early` (salida en falso, último). Modos: clásico o eliminación (cae el más lento).
- **Adivina el número**: sin cuenta atrás; 60 s para contestar. Una respuesta por ronda. La respuesta no
  viaja al móvil hasta los resultados. Exacto = ¡Clavado! (+3). *Sin pasarse* también vale (estilo
  «precio justo»). Banco de 76 «¿En qué año…?» sin repetir en la partida; o hasta 30 preguntas propias
  (solo el anfitrión las ve en la sala de espera; una ronda por pregunta). Se aceptan «3,49», «3.49» y
  «12.000».
- **Subasta de segundos**: premio de 1–3 ⭐ al azar en cada ronda. Hay que estar pulsando en el 0 (si no,
  pujas 0); al soltar, eso es tu puja, limitada a lo que te queda. Gana el único que más aguantó; si hay
  empate arriba nadie gana. Todos pagan. **Faroles**: en los resultados solo se ve quién ganó; ni los
  tiempos de los demás viajan al móvil hasta el final; quién ha soltado ya sí viaja (`done_ids`) pero no
  se enseña en pantalla. Ranking: estrellas y, si
  empatan, quien menos gastó. Cambiar de app mientras pulsas = soltar en ese momento.
- Mecánica propia: no copia ningún concurso ni su formato.

## Servidor (Supabase `chispa`, prefijo `clv_`)
- Mismo patrón que Halloween: tablas sin acceso directo, todo por RPC `security definer`; las internas
  `clv__*` sin `EXECUTE` para nadie; `clv_room_signal` (código + versión) es lo único legible.
- **Plazos sin temporizadores en el servidor**: `clv_tick` lo llama cualquier móvil cuando vence un plazo
  (elegir tiempo, ronda que no acaba); el servidor comprueba la hora y actúa. Todos los móviles lo llaman
  como mucho cada 2,5 s; es idempotente.
- **Acciones con `p_round`**: si la ronda ya no es la actual (doble toque, dos anfitriones) no hacen nada.
- Durante la cuenta, `clv_get_state` solo devuelve quién ha terminado (`done_ids`), nunca tiempos ajenos.
- Aviso inmediato por Realtime Broadcast desde la BD + sondeo de versión cada 3 s (igual que Halloween).

## Interfaz
- Formato `MM:SS.mmm` (punto antes de las milésimas, como un cronómetro), con rótulos min / seg / milésimas
  debajo en las pantallas grandes.
- Tema por variables CSS en `<html data-theme>`; neutro por defecto. El tema Navidad cambia colores,
  tipografía del título y añade nieve, nunca en la cuenta ni en el gris.
- Ajustes del anfitrión: cambios en fila y sin pisar lo que se acaba de tocar con respuestas antiguas del
  servidor (fallo encontrado en las pruebas al pulsar "−" rápido).
- Iconos: 16 neutros + 12 navideños, siempre todos disponibles.

## Despliegue
- GitHub Pages con Actions (repo público `clavado`), `base: './'` y routing por hash, como Halloween.
