"""Genera el banco de Adivina el número desde supabase/bank/*.txt.

Cada línea: pregunta|respuesta|unidad (unidad opcional). Las de año empiezan por «¿En qué año».
Salida: supabase/migrations/007_clv_bank_data.sql y src/lib/bankCats.ts.
Para ampliar: añade líneas a los .txt, ejecuta `python scripts/bank.py` y aplica 007 en Supabase
(se puede volver a aplicar: actualiza las que ya existen).
"""
import json
import os

ROOT = os.path.join(os.path.dirname(__file__), '..')
CATS = [
    ('historia', '📜', 'Historia'),
    ('cine', '🎬', 'Cine y series'),
    ('musica', '🎵', 'Música'),
    ('ciencia', '🔬', 'Ciencia y tecnología'),
    ('deporte', '⚽', 'Deportes'),
    ('geo', '🌍', 'Geografía'),
    ('animales', '🐾', 'Animales y cuerpo humano'),
    ('espana', '🇪🇸', 'España'),
    ('navidad', '🎄', 'Navidad'),
    ('cifras', '🔢', 'Cifras del día a día'),
]


def esc(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


rows = []
seen = set()
for c, _, _ in CATS:
    with open(os.path.join(ROOT, 'supabase', 'bank', f'{c}.txt'), encoding='utf8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            p = line.split('|')
            assert len(p) in (2, 3), line
            q, a = p[0], p[1].replace(',', '.')
            float(a)
            u = p[2] if len(p) == 3 else ''
            assert q not in seen, f'repetida: {q}'
            seen.add(q)
            rows.append((c, q, a, u))

sql = (
    '-- Preguntas del banco (generado desde supabase/bank/*.txt con scripts/bank.py)\n'
    'insert into clv_bank (cat, question, answer, unit) values\n'
    + ',\n'.join(f'({esc(c)}, {esc(q)}, {a}, {esc(u)})' for c, q, a, u in rows)
    + '\non conflict (question) do update set cat = excluded.cat, answer = excluded.answer, unit = excluded.unit;\n'
)
with open(os.path.join(ROOT, 'supabase', 'migrations', '007_clv_bank_data.sql'), 'w', encoding='utf8') as f:
    f.write(sql)

cats = [{'id': c, 'icon': i, 'name': n, 'count': sum(1 for r in rows if r[0] == c)} for c, i, n in CATS]
with open(os.path.join(ROOT, 'src', 'lib', 'bankCats.ts'), 'w', encoding='utf8') as f:
    f.write(
        '// Categorías del banco de Adivina el número (generado por scripts/bank.py)\n'
        f'export const BANK_CATS = {json.dumps(cats, ensure_ascii=False, indent=2)};\n\n'
        f'export const BANK_TOTAL = {len(rows)};\n'
    )
for c in cats:
    print(c['id'], c['count'])
print('total', len(rows))
