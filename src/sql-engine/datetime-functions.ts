// Constructeurs et registres date/heure : DATE, TIME, TIMESTAMP, CURRENT DATE|TIME|TIMESTAMP, CURDATE, CURTIME, NOW.
import { RpgDate, RpgTime, RpgTimestamp } from '../datetime';
import type { DateTimeKind, DateTimeValue } from '../datetime';
import type { CallExpr, SqlExpr } from './expression';
import { currentValue, toDateTime } from './datetime-value';
import { diffFunction } from './datetime-diff';
import { formatFunction } from './datetime-format';
import type { SqlValue } from './evaluate';
import { partFunction } from './datetime-parts';
import { SqlError } from './types';
import type { HostVariables } from './types';

const REGISTERS: { [name: string]: DateTimeKind } = {
  CURRENT_DATE: 'date', CURDATE: 'date', CURRENT_TIME: 'time', CURTIME: 'time', CURRENT_TIMESTAMP: 'timestamp', NOW: 'timestamp',
};
export const DATETIME_FUNCTIONS = new Set(['DATE', 'TIME', 'TIMESTAMP', ...Object.keys(REGISTERS)]);

// undefined : ce n'est pas une fonction date/heure
export function dateTimeFunction(call: CallExpr, ev: (e: SqlExpr) => any, hostVars: HostVariables): DateTimeValue | null | undefined {
  const name = call.name;
  const arity = (min: number, max: number) => {
    if (call.args.length < min || call.args.length > max) throw new SqlError(`Nombre d'arguments invalide pour ${name}`, -170, '42605');
  };
  if (name in REGISTERS) {
    arity(0, name === 'CURRENT_TIMESTAMP' ? 1 : 0);
    return currentValue(REGISTERS[name], hostVars.now?.() ?? new Date());
  }
  if (name === 'DATE' || name === 'TIME') {
    arity(1, 1);
    const value = ev(call.args[0]);
    return value === null ? null : toDateTime(name === 'DATE' ? 'date' : 'time', value);
  }
  if (name !== 'TIMESTAMP') return undefined;
  arity(1, 2);
  const first = ev(call.args[0]);
  if (call.args.length === 1) return first === null ? null : toDateTime('timestamp', first);
  const second = ev(call.args[1]);
  if (first === null || second === null) return null;
  // TIMESTAMP(précision) : seule la précision 6 est représentée
  if (call.args[1].kind === 'literal' && typeof second === 'number') return toDateTime('timestamp', first);
  return new RpgTimestamp(toDateTime('date', first) as RpgDate, toDateTime('time', second) as RpgTime, 0);
}

// Toutes les fonctions date/heure ; undefined : autre fonction
export function dateFunction(call: CallExpr, ev: (e: SqlExpr) => any, hostVars: HostVariables): SqlValue | undefined {
  const value = dateTimeFunction(call, ev, hostVars);
  if (value !== undefined) return value;
  const part = partFunction(call, ev);
  if (part !== undefined) return part;
  const diff = diffFunction(call, ev);
  return diff !== undefined ? diff : formatFunction(call, ev, hostVars);
}
