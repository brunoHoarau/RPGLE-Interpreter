// Type cible de CAST(x AS type) (réf. Db2 for i SQL : CAST specification). Types supportés : SMALLINT, INTEGER, BIGINT,
// DECIMAL/NUMERIC, DOUBLE, FLOAT (double précision), CHAR, VARCHAR. Tout le reste (REAL, DECFLOAT, dates, objets, CCSID, FOR BIT DATA…) est refusé.
import type { SqlType } from './expr-type';

export type TypeToken = { kind: string; value?: string | number };

export function parseTargetType(peek: () => TypeToken | undefined, advance: () => void, fail: () => never): SqlType {
  const word = () => {
    const t = peek();
    return t?.kind === 'word' ? String(t.value).toUpperCase() : undefined;
  };
  // (n[, m]) facultatif : au plus `max` entiers
  const numbers = (max: number): number[] => {
    if (peek()?.kind !== 'lparen') return [];
    advance();
    const out: number[] = [];
    for (;;) {
      const t = peek();
      if (t?.kind !== 'number' || !Number.isInteger(t.value)) return fail();
      out.push(t.value as number);
      advance();
      if (peek()?.kind === 'comma' && out.length < max) { advance(); continue; }
      break;
    }
    if (peek()?.kind !== 'rparen') return fail();
    advance();
    return out;
  };
  const name = word();
  if (name === undefined) return fail();
  advance();
  switch (name) {
    case 'SMALLINT': return { kind: 'int', bits: 16 };
    case 'INTEGER': case 'INT': return { kind: 'int', bits: 32 };
    case 'BIGINT': return { kind: 'int', bits: 64 };
    case 'DECIMAL': case 'DEC': case 'NUMERIC': case 'NUM': {
      const [p = 5, s = 0] = numbers(2);
      return p < 1 || p > 63 || s > p ? fail() : { kind: 'dec', p, s };
    }
    case 'DOUBLE':
      if (word() === 'PRECISION') advance();
      return { kind: 'double' };
    case 'FLOAT': {
      // FLOAT(n) avec n <= 24 est un REAL (simple précision) : non simulé
      const [n = 53] = numbers(1);
      return n < 25 || n > 53 ? fail() : { kind: 'double' };
    }
    case 'CHAR': case 'CHARACTER': case 'VARCHAR': {
      let varying = name === 'VARCHAR';
      if (!varying && word() === 'VARYING') { advance(); varying = true; }
      const [n] = numbers(1);
      if (n === undefined && varying) return fail();
      const length = n ?? 1;
      return length < 1 || length > 32765 ? fail() : { kind: 'char', n: length, varying };
    }
    default: return fail();
  }
}
