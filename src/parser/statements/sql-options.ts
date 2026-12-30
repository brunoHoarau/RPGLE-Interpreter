// EXEC SQL SET OPTION : instruction de précompilation (non exécutable) qui fixe les options SQL du module.
// Les options sans effet sur l'émulation sont acceptées ; COMMIT = *NONE est honoré ; toute option dont l'effet
// n'est pas simulé est refusée plutôt qu'ignorée (Db2 for i SQL Reference, SET OPTION).
import type { Token } from '../../types';
import { unsupported } from '../constants';

export interface SqlOptions { commitNone?: true }

// Options sans effet sur l'émulation (tables en mémoire, bibliothèques non modélisées, pas de débogueur ni de plan d'accès)
const NO_EFFECT = new Set([
  'ALWBLK', 'ALWCPYDTA', 'BINDOPT', 'CLOSQLCSR', 'CNULRQD', 'COMPILEOPT', 'CONACC', 'DATSEP', 'DBGVIEW', 'DFTRDBCOL', 'DLYPRP',
  'DYNDFTCOL', 'DYNUSRPRF', 'EVENTF', 'INCFILE', 'LANGID', 'MONITOR', 'NAMING', 'OPTLOB', 'OUTPUT', 'RDBCNNMTH', 'SQLCA',
  'SQLCURRULE', 'SQLPATH', 'TGTRLS', 'TIMSEP', 'USRPRF',
]);
// Options dont une seule valeur correspond à l'émulation : dates et heures SQL en ISO, tri *HEX (EBCDIC), séparateur décimal point
const ONLY_VALUE: { [option: string]: string } = { DATFMT: '*ISO', TIMFMT: '*ISO', SRTSEQ: '*HEX', DECMPT: '*PERIOD', EXTIND: '*NO' };
const COMMIT_VALUES = new Set(['*NONE', '*CHG', '*CS', '*ALL', '*RR']);

// Découpe « a = v , b = ( 1 , 2 ) » aux virgules hors parenthèses et hors chaîne
function splitOptions(text: string): string[] {
  const parts: string[] = [];
  let depth = 0, quoted = false, from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'") quoted = !quoted;
    else if (!quoted && c === '(') depth++;
    else if (!quoted && c === ')') depth--;
    else if (!quoted && depth === 0 && c === ',') { parts.push(text.slice(from, i)); from = i + 1; }
  }
  parts.push(text.slice(from));
  return parts.map(part => part.trim());
}

export const isSetOption = (sql: string): boolean => /^\s*set\s+option\b/i.test(sql);

export function parseSetOption(sql: string, at: Token, options: SqlOptions): void {
  const list = sql.replace(/^\s*set\s+option\b/i, '').trim();
  for (const item of splitOptions(list)) {
    const m = /^([A-Za-z]+)\s*=\s*(.+)$/s.exec(item);
    if (!m) throw unsupported(`SET OPTION ${item.toUpperCase()}`, at);
    const name = m[1].toUpperCase();
    const value = m[2].trim().toUpperCase();
    if (name === 'COMMIT') {
      if (!COMMIT_VALUES.has(value)) throw unsupported(`SET OPTION COMMIT = ${value}`, at);
      if (value === '*NONE') options.commitNone = true;
      else delete options.commitNone;
    } else if (name === 'DECRESULT') {
      // Seules les valeurs par défaut (31, 31, 0) sont simulées (AVG sur DECIMAL)
      if (value.replace(/\s+/g, '') !== '(31,31,0)') throw unsupported(`SET OPTION DECRESULT = ${value}`, at);
    } else if (name in ONLY_VALUE) {
      if (value !== ONLY_VALUE[name]) throw unsupported(`SET OPTION ${name} = ${value}`, at);
    } else if (!NO_EFFECT.has(name)) {
      throw unsupported(`SET OPTION ${name}`, at);
    }
  }
}
