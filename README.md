# ¡Clavado!

Juego para el móvil (sin instalar nada): sale un tiempo, todos lo cuentan mentalmente con la pantalla
apagada y gana quien más se acerca.

**URL pública:** https://davsan96-a11y.github.io/clavado/

## Juegos

| Juego | De qué va |
|---|---|
| ⏱️ **¡Clavado!** | Sale un tiempo; en el 0 la pantalla se apaga y cuentas de cabeza. Con *Cronómetro: se oculta a los 3 s* es el **Reto del 10** (botón 🔟 en la sala). |
| ⚡ **Reflejos** | Pantalla roja que se pone verde en un momento al azar. Gana el más rápido; tocar antes es salida en falso. |
| 🔢 **Adivina el número** | Pregunta con respuesta numérica: 76 «¿En qué año…?» o tus propias preguntas (precios, edades, «¿cuántas lentejas hay en el bote?»). Gana quien más se acerque. |
| 💰 **Subasta de segundos** | Cada uno tiene una bolsa de segundos. Se subasta un premio de 1–3 ⭐: mantén el dedo; gana quien suelte el último, pero todos pagan lo que aguantaron. Las pujas no se ven hasta el final. |

## Cómo se juega

1. El anfitrión abre la URL → **Crear sala** → nombre + icono. Sale el código de 4 letras, el QR y el
   **PIN de anfitrión**.
2. El resto escanea el QR (o abre la URL y escribe el código), pone su nombre y elige icono.
3. En la sala de espera el anfitrión elige el **juego** y sus opciones. En ¡Clavado!:
   - **Modo**: ⏱️ Clásico · 👑 Rey del tiempo (el ganador elige el siguiente) · 🔁 Por turnos ·
     🎙️ El anfitrión elige · 📈 Escalera · 💥 Eliminación.
   - **Cómo se empieza**: *Todos a la vez* (Listo → 3, 2, 1 → pantalla gris) o *A su ritmo* (cada uno toca
     para empezar y otra vez para parar).
   - Rondas, rango de tiempos, precisión (segundos / décimas / milésimas), *Sin pasarse*, puntos por puesto o
     por precisión, bonus ¡Clavado!, sonido y tema (Neutro o 🎄 Navidad).
4. En cada ronda sale el tiempo en grande (`00:15.000`). En el 0 la pantalla se queda gris: cuenta en tu
   cabeza y toca cuando creas que ha pasado. Cuando han tocado todos: tu tiempo, tu error y el ranking.
5. Al final: podio, clasificación y premios (mejor clavada, el más regular, el que siempre se pasa…).

- Si alguien recarga o cierra la web, al volver entra en su partida. Si bloquea el móvil o cambia de app
  mientras cuenta, ese intento es nulo.
- **⚙️ Opciones del anfitrión**: cerrar la ronda si alguien no toca, terminar ya, volver a la sala de espera.
- **El anfitrión pierde el móvil**: en otro, *Unirme a una sala → Soy el anfitrión y he perdido mi móvil*.
- **A un jugador se le cierra**: *Unirme → Ya estaba jugando y se me ha cerrado* + el anfitrión teclea su PIN.

## Desarrollo

```bash
npm install
npm run dev                      # http://localhost:5173
npm run build
npx playwright install chromium webkit
npm run test:e2e                 # reglas del servidor + partidas completas, Chromium y WebKit
node scripts/stress.mjs 30 3     # carga en tiempo real: 30 clientes con su propio WebSocket
```

- Frontend: Vite + React + TypeScript, routing por hash, `qrcode`.
- Backend: Supabase, proyecto `chispa` (`pydsarqfzwtnzozvlgyv`). Todo lleva prefijo `clv_`.
  Esquema en [`supabase/migrations/`](supabase/migrations/).
- Despliegue: cada push a `main` publica en GitHub Pages (`.github/workflows/deploy.yml`).
- Decisiones: [`DECISIONES.md`](DECISIONES.md) · Pruebas: [`PRUEBAS.md`](PRUEBAS.md).

## Borrar los datos

En el **SQL Editor** de Supabase (proyecto `chispa`).

**Solo las partidas** (la app sigue funcionando):

```sql
delete from clv_rooms;   -- borra en cascada jugadores, rondas, intentos y señales
```

**La app entera** (solo objetos `clv_`):

```sql
alter publication supabase_realtime drop table clv_room_signal;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'clv\_%'
  loop
    execute format('drop function if exists %s cascade', f.sig);
  end loop;
end $$;

drop table if exists clv_attempts, clv_rounds, clv_room_signal, clv_bank_years cascade;
alter table if exists clv_rooms drop constraint if exists clv_rooms_chooser_fk;
drop table if exists clv_players, clv_rooms cascade;
```

## Banco de Adivina el número

1.027 preguntas de fechas y cifras en 10 categorías (100+ cada una), en `supabase/bank/*.txt`
(una por línea: `pregunta|respuesta|unidad`; las de año empiezan por «¿En qué año»).
Para ampliar: añade líneas, ejecuta `python scripts/bank.py` (regenera `src/lib/bankCats.ts` y
`supabase/migrations/007_clv_bank_data.sql`) y aplica esa migración en Supabase; las que ya existen se actualizan.
