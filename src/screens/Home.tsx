import { navigate } from '../lib/router';
import type { Session } from '../lib/types';
import { Logo, useUi } from '../components/ui';
import { TimeDisplay } from '../components/TimeDisplay';

export function Home({ session, onForget }: { session: Session | null; onForget: () => void }) {
  const { confirm } = useUi();

  const forget = async () => {
    const ok = await confirm({
      title: '¿Olvidar esta partida?',
      body: `Este móvil dejará de entrar automáticamente en la sala ${session?.roomCode}. Para volver tendrías que unirte con otro nombre.`,
      ok: 'Olvidar',
      danger: true,
    });
    if (ok) onForget();
  };

  return (
    <div className="page home">
      <div className="home-hero">
        <Logo />
        <p className="home-tag">¿Cuánto duran 15 segundos en tu cabeza?</p>
        <div className="home-demo" aria-hidden="true">
          <TimeDisplay ms={15000} size="md" caption={false} />
        </div>
      </div>
      <div className="stack">
        <button className="btn btn-primary" onClick={() => navigate('unirse')}>
          Unirme a una sala
        </button>
        <button className="btn btn-outline" onClick={() => navigate('crear')}>
          Crear sala
        </button>
        {session && (
          <button className="btn btn-soft" onClick={() => navigate(`sala/${session.roomCode}`)}>
            Volver a mi partida · sala {session.roomCode}
          </button>
        )}
        {session && (
          <button className="link muted-link" onClick={forget}>
            Olvidar esta partida
          </button>
        )}
      </div>

      <details className="card howto">
        <summary>¿Cómo se juega?</summary>
        <ol>
          <li>En la pantalla sale un tiempo, por ejemplo <b>00:15.000</b>.</li>
          <li>Cuenta atrás 3, 2, 1… y la pantalla se queda en gris.</li>
          <li>Cuenta mentalmente y toca la pantalla cuando creas que ha pasado ese tiempo.</li>
          <li>Gana quien más se acerque. ¡Si lo clavas, hay bonus!</li>
        </ol>
      </details>
      <p className="muted small center home-foot">Sin registros. Solo tu nombre y el código de la sala.</p>
    </div>
  );
}
