const path = require('path');

const OUT = path.join(__dirname, '../../../out');
const { parseIso, isDateTimeType } = require(path.join(OUT, 'datetime'));

const TEXT_TYPES = ['char', 'varchar', 'ucs2', 'varucs2', 'graph', 'vargraph'];
const DECIMAL = /^[+-]?\d+(\.\d+)?$/;
const isNumeric = dataType => !TEXT_TYPES.includes(dataType.typeName)
  && ['packed', 'zoned', 'int', 'uns', 'float', 'bindec'].includes(dataType.typeName);

// Valeur fournie par le test -> valeur attendue par le moteur
function convertParam(p, value) {
  const type = p.dataType.typeName;
  if (typeof value !== 'string') return value;
  if (isNumeric(p.dataType)) {
    if (!DECIMAL.test(value)) throw new Error(`paramètre ${p.name.toUpperCase()} : valeur décimale invalide "${value}"`);
    return Number(value);
  }
  if (isDateTimeType(type)) {
    const parsed = parseIso(type, value);
    if (!parsed) throw new Error(`paramètre ${p.name.toUpperCase()} : valeur ${type.toUpperCase()} invalide "${value}" (format *ISO attendu)`);
    return parsed;
  }
  return value;
}

// Arguments du moteur pour les paramètres déclarés : clés insensibles à la casse, inconnue refusée
function convertArgs(declared, params) {
  for (const name of Object.keys(params)) {
    if (!declared.some(p => p.name.toUpperCase() === name.toUpperCase())) {
      throw new Error(`paramètre ${name} inconnu`);
    }
  }
  const args = declared.map(p => {
    const key = Object.keys(params).find(k => k.toUpperCase() === p.name.toUpperCase());
    return key === undefined ? undefined : convertParam(p, params[key]);
  });
  // %PARMS : les paramètres omis en fin de liste ne sont pas passés
  while (args.length > 0 && args[args.length - 1] === undefined) args.pop();
  return args;
}

module.exports = { convertArgs };
