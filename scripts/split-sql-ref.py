"""Découpe un PDF de référence en sections (d'après ses signets) pour grep ciblé.
Usage : python scripts/split-sql-ref.py docs/technique/refDb2i.pdf skills/sql-ref [niveau_max=3]
Sortie : un .txt par signet de niveau <= niveau_max + INDEX.md (fichier, pages, chapitre).
"""
import re, sys, pathlib
import pymupdf

pdf, out = sys.argv[1], pathlib.Path(sys.argv[2])
maxlvl = int(sys.argv[3]) if len(sys.argv) > 3 else 3
doc = pymupdf.open(pdf)
toc = [t for t in doc.get_toc() if t[0] <= maxlvl]
out.mkdir(parents=True, exist_ok=True)
for f in out.glob('*.txt'):
    f.unlink()

def slug(s):
    return re.sub(r'[^A-Za-z0-9]+', '-', s).strip('-')[:50].lower() or 'x'

chapter = ''
lines = ['# Index de la référence SQL', '', 'fichier | pages | chapitre > titre', '--- | --- | ---']
for i, (lvl, title, page) in enumerate(toc):
    if lvl == 1:
        chapter = title
    end = toc[i + 1][2] if i + 1 < len(toc) else doc.page_count
    end = max(end, page)
    name = f'{i:04d}-{slug(title)}.txt'
    body = '\n'.join(doc[p - 1].get_text() for p in range(page, end + 1))
    (out / name).write_text(f'# {title} (p.{page}-{end})\n\n{body}', encoding='utf-8')
    lines.append(f'{name} | {page}-{end} | {chapter} > {"  " * (lvl - 2)}{title}')
(out / 'INDEX.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
print(len(toc), 'sections')
