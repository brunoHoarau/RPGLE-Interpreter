const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '../../../out');
const { Lexer } = require(path.join(OUT, 'lexer'));
const { Parser } = require(path.join(OUT, 'parser'));
const { Interpreter } = require(path.join(OUT, 'interpreter'));

const { buildContext, callsOf } = require('./context');
const { addDisplays, createScreens } = require('./screens');
const { writeTrace } = require('./trace');
const { convertArgs } = require('./params');
const { ProcedureHandle } = require('./procedure');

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

  // Procédure isolée du programme : chaque appel repart d'un état neuf
  proc(name) {
    return new ProcedureHandle(this, name);
  }

  // Un échec avant l'exécution (parse, paramètres) ne doit pas laisser l'état du call précédent
  reset() {
    this.interpreter = undefined;
    this.screens = undefined;
  }

  parse() {
    return new Parser(new Lexer(this.source).tokenize()).parse();
  }

  // Exécute invoke(interpreter) sur un interpréteur neuf ; renvoie son résultat et les DSPLY
  run(invoke) {
    this.reset();
    const context = buildContext(this.options);
    addDisplays(context, this.options);
    const screens = this.options.screens ? createScreens(this.options.screens) : undefined;
    this.screens = screens;
    const interpreter = new Interpreter(context, { readableDsply: true, screens: screens && screens.factory });
    this.interpreter = interpreter;
    let result;
    try {
      result = invoke(interpreter);
    } finally {
      writeTrace(path.basename(this.file), this.replayScreens); // même en cas d'échec : on veut revoir les écrans
    }
    if (screens && screens.remaining() > 0) {
      throw new Error(`scénario d'écrans : ${screens.remaining()} étape(s) non consommée(s)`);
    }
    const output = interpreter.runtime.getOutput()
      .filter(line => line.startsWith('[DSPLY'))
      .map(line => line.replace(/^\[DSPLY[^\]]*\]+ /, ''));
    return { result, output };
  }

  async call(params = {}) {
    this.reset();
    const ast = this.parse();
    const declared = ast.parameters ?? [];
    const args = convertArgs(declared, params);
    const { result: finals, output } = this.run(interpreter => interpreter.call(ast, args));
    const resultParams = {};
    declared.forEach((p, i) => { resultParams[p.name.toUpperCase()] = finals[i]; });
    return { params: resultParams, output };
  }
}

module.exports = { Program };
