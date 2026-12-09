import { DataTypeNode, DimNode } from '../../types';
import { ParserState } from '../state';
import { unsupported } from '../constants';

// Valeurs des éléments d'un tableau CTDATA : `perrcd` éléments de la longueur du type par enregistrement,
// lus dans la section **CTDATA du nom (les éléments sans donnée gardent la valeur par défaut du type)
export function ctdataRecords(p: ParserState, name: string, type: DataTypeNode, dim: DimNode | undefined, perrcd: number): (string | number)[] {
  const label = name.toUpperCase();
  if (!dim) throw new Error(`CTDATA exige DIM (tableau ${label})`);
  if (dim.auto) throw unsupported(`CTDATA avec DIM(*AUTO) (tableau ${label})`, p.peek());
  if (type.typeName !== 'char' && type.typeName !== 'packed' && type.typeName !== 'zoned') {
    throw unsupported(`CTDATA sur le type ${type.typeName.toUpperCase()} (tableau ${label})`, p.peek());
  }
  const records = p.ctdata.get(name.toLowerCase());
  if (!records) throw new Error(`Section **CTDATA ${label} absente en fin de source (tableau ${label})`);
  if (records.length * perrcd - perrcd >= dim.max) {
    throw new Error(`Section **CTDATA ${label} : trop d'enregistrements pour DIM(${dim.max}) avec PERRCD(${perrcd})`);
  }
  p.ctdataUsed.add(name.toLowerCase());
  const length = type.length ?? 1;
  const values: (string | number)[] = [];
  for (const record of records) {
    for (let j = 0; j < perrcd && values.length < dim.max; j++) {
      const text = record.substr(j * length, length);
      values.push(type.typeName === 'char' ? text : numeric(text, type, label));
    }
  }
  return values;
}

function numeric(text: string, type: DataTypeNode, label: string): number {
  const digits = text.trim();
  if (digits === '') return 0;
  if (!/^[+-]?[0-9]+$/.test(digits)) throw new Error(`Section **CTDATA ${label} : '${digits}' n'est pas un nombre`);
  return parseInt(digits, 10) / 10 ** (type.decimals ?? 0);
}
