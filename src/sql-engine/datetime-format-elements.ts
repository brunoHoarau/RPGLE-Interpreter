// Éléments de format de VARCHAR_FORMAT et TIMESTAMP_FORMAT (réf. Db2 for i SQL : tables des éléments de format).
import { SqlError } from './types';

export const SEPARATORS = "-./,';: ";
const ELEMENTS = new Set(['AM', 'PM', 'A.M.', 'P.M.', 'CC', 'DAY', 'Day', 'day', 'DY', 'Dy', 'dy', 'D', 'DD', 'DDD', 'FF', 'HH', 'HH12', 'HH24', 'ID', 'IW',
  'I', 'IY', 'IYY', 'IYYY', 'J', 'MI', 'MM', 'MONTH', 'Month', 'month', 'MON', 'Mon', 'mon', 'MS', 'NNNNNN', 'Q', 'RR', 'RRRR', 'SS', 'SSSSS', 'US',
  'W', 'WW', 'Y', 'YY', 'YYY', 'YYYY']);

export type FormatToken = { element: string } | { separator: string };

const invalidFormat = (format: string) => new SqlError(`Chaîne de format invalide : '${format}'`, -171, '42815');

// Découpage en éléments : le plus long élément connu l'emporte (DDYYYY = DD + YYYY) ; les séparateurs passent tels quels
export function tokenizeFormat(format: string): FormatToken[] {
  const tokens: FormatToken[] = [];
  let i = 0;
  while (i < format.length) {
    const fraction = /^FF(1[0-2]|[1-9])/.exec(format.slice(i));
    const element = fraction ? fraction[0] : [6, 5, 4, 3, 2, 1].map(n => format.slice(i, i + n)).find(c => c.length > 0 && ELEMENTS.has(c));
    if (element) {
      tokens.push({ element });
      i += element.length;
    } else if (SEPARATORS.includes(format[i])) {
      tokens.push({ separator: format[i++] });
    } else {
      throw invalidFormat(format);
    }
  }
  if (!tokens.some(t => 'element' in t)) throw invalidFormat(format);
  return tokens;
}

// Composantes d'horodatage renseignées par chaque élément : un élément ne peut pas en recouper un autre (TIMESTAMP_FORMAT)
export const COMPONENTS: { [element: string]: string[] } = {
  Y: ['year'], YY: ['year'], YYY: ['year'], YYYY: ['year'], RR: ['year'], RRRR: ['year'],
  MM: ['month'], MONTH: ['month'], Month: ['month'], month: ['month'], MON: ['month'], Mon: ['month'], mon: ['month'],
  DD: ['day'], DDD: ['month', 'day'], J: ['year', 'month', 'day'],
  HH: ['hour'], HH12: ['hour'], HH24: ['hour'], MI: ['minute'], SS: ['second'], SSSSS: ['hour', 'minute', 'second'],
  NNNNNN: ['fraction'], AM: ['meridian'], PM: ['meridian'], 'A.M.': ['meridian'], 'P.M.': ['meridian'],
};
export const componentsOf = (element: string): string[] => (element.startsWith('FF') ? ['fraction'] : COMPONENTS[element] ?? []);
