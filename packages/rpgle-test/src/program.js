const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '../../../out');
const { Lexer } = require(path.join(OUT, 'lexer'));
const { Parser } = require(path.join(OUT, 'parser'));
const { Interpreter } = require(path.join(OUT, 'interpreter'));
const { parseIso, isDateTimeType } = require(path.join(OUT, 'datetime'));

const { buildContext, callsOf } = require('./context');
const { addDisplays, createScreens } = require('./screens');
const { writeTrace } = require('./trace');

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

class Program {
  constructor(file, options = {}) {
    this.file = path.resolve(process.cwd(), file);
    this.options = options;
    this.source = fs.readFileSync(this.file, 'utf8');
    // Valide les bouchons dès le load et retient leurs noms
    this.mockNames = Object.keys(buildContext(options).programs);
  }

  // Paramètres de chaque appel du bouchon lors du dernier call
  calls(name) {
    if (!this.mockNames.includes(name.toUpperCase())) {
      throw new Error(`bouchon ${name} inconnu : déclarez-le dans programs`);
    }
    return callsOf(this.interpreter ? this.interpreter.mockCalls : [], name);
  }

  // Écrans vus (affichés ou attendus) lors du dernier call
  get shown() {
    return this.screens ? [...this.screens.shown] : [];
  }

  // Écrans à rejouer (mode « voir ») : un par EXFMT ou écran distinct, contrairement à shown
  get replayScreens() {
    return this.screens ? [...this.screens.replay] : [];
  }

  // Lignes courantes d'une table après le dernier call
  table(name) {
    const table = this.interpreter && this.interpreter.tables[name.toUpperCase()];
    if (!table) throw new Error('table ' + name + ' inconnue');
    return table.data;
  }

  // Valeur d'une variable du programme après le dernier call
  variable(name) {
    if (!this.interpreter) {
      throw new Error(`variable ${name.toUpperCase()} : lecture impossible avant le premier call`);
    }
    const value = this.interpreter.runtime.lookup(name);
    if (value === undefined) throw new Error(`variable ${name.toUpperCase()} inconnue`);
    return value;
  }

  async call(params = {}) {
    // Un échec de parse ou de contexte ne doit pas laisser l'état du call précédent
    this.interpreter = undefined;
    this.screens = undefined;
    const ast = new Parser(new Lexer(this.source).tokenize()).parse();
    const declared = ast.parameters ?? [];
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
    const context = buildContext(this.options);
    addDisplays(context, this.options);
    const screens = this.options.screens ? createScreens(this.options.screens) : undefined;
    this.screens = screens;
    const interpreter = new Interpreter(context, { readableDsply: true, screens: screens && screens.factory });
    this.interpreter = interpreter;
    let finals;
    try {
      finals = interpreter.call(ast, args);
    } finally {
      writeTrace(path.basename(this.file), this.replayScreens); // même en cas d'échec : on veut revoir les écrans
    }
    if (screens && screens.remaining() > 0) {
      throw new Error(`scénario d'écrans : ${screens.remaining()} étape(s) non consommée(s)`);
    }
    const output = interpreter.runtime.getOutput()
      .filter(line => line.startsWith('[DSPLY'))
      .map(line => line.replace(/^\[DSPLY[^\]]*\]+ /, ''));
    const resultParams = {};
    declared.forEach((p, i) => { resultParams[p.name.toUpperCase()] = finals[i]; });
    return { params: resultParams, output };
  }
}

module.exports = { Program };
