// Données de compilation : sections « **CTDATA nom » en fin de source (RPG IV)
import { unsupported } from './parser/constants';
import { Token } from './token-types';

export type CtdataSections = Map<string, string[]>;

// Sépare le source de ses sections ** (la première ligne **FREE est conservée) ;
// les enregistrements d'une section vont jusqu'à la section suivante. Les numéros de ligne du source ne changent pas.
export function splitCtdata(code: string): { code: string; sections: CtdataSections } {
  const sections: CtdataSections = new Map();
  const lines = code.split('\n');
  const first = lines.findIndex(l => l.startsWith('**') && !/^\*\*free\s*$/i.test(l.trimEnd()));
  if (first < 0) return { code, sections };
  let current: string[] | undefined;
  for (const raw of lines.slice(first)) {
    const line = raw.replace(/\r$/, '');
    if (line.startsWith('**')) {
      const m = /^\*\*ctdata\s*\(?\s*([A-Za-z_][A-Za-z0-9_#@$]*)\s*\)?\s*$/i.exec(line);
      if (!m) throw unsupported(`La section ${line.trim().split(/\s+/)[0].toUpperCase()} en fin de source`, { line: first + 1 } as Token);
      const name = m[1].toLowerCase();
      if (sections.has(name)) throw new Error(`Section **CTDATA ${m[1].toUpperCase()} indiquée deux fois`);
      sections.set(name, current = []);
    } else current!.push(line);
  }
  for (const records of sections.values()) {
    if (records.length > 0 && records[records.length - 1] === '') records.pop();
  }
  return { code: lines.slice(0, first).join('\n'), sections };
}
