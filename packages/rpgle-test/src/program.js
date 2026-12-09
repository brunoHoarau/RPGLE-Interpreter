const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '../../../out');
const { Lexer } = require(path.join(OUT, 'lexer'));
const { Parser } = require(path.join(OUT, 'parser'));
const { Interpreter } = require(path.join(OUT, 'interpreter'));

const { buildContext } = require('./context');
const { addDisplays, createScreens } = require('./screens');
const { writeTrace } = require('./trace');
const { convertArgs } = require('./params');
const { ProcedureHandle } = require('./procedure');
const { Session } = require('./session');
const { Inspectable, displayed } = require('./inspect');

class Program extends Inspectable {
  constructor(file, options = {}) {
    super();
    this.file = path.resolve(process.cwd(), file);
    this.options = options;
    this.source = fs.readFileSync(this.file, 'utf8');
    // Valide les bouchons dès le load et retient leurs noms
    const context = buildContext(options);
    this.mockNames = Object.keys(context.programs);
    this.stubNames = Object.keys(context.procedureStubs);
  }

  // Écrans vus (affichés ou attendus) lors du dernier call
  get shown() {
    return this.screens ? [...this.screens.shown] : [];
  }

  // Écrans à rejouer (mode « voir ») : un par EXFMT ou écran distinct, contrairement à shown
  get replayScreens() {
    return this.screens ? [...this.screens.replay] : [];
  }

  // Procédure isolée du programme : chaque appel repart d'un état neuf
  proc(name) {
    return new ProcedureHandle(this, name);
  }

  // Session : plusieurs appels de procédures sur un état partagé
  session() {
    return new Session(this);
  }

  get name() {
    return path.basename(this.file);
  }

  // Un échec avant l'exécution (parse, paramètres) ne doit pas laisser l'état du call précédent
  reset() {
    this.interpreter = undefined;
    this.screens = undefined;
  }

  parse() {
    return new Parser(new Lexer(this.source).tokenize()).parse();
  }

  // Contexte neuf (copie profonde des tables) et interpréteur neuf
  open() {
    const context = buildContext(this.options);
    addDisplays(context, this.options);
    const screens = this.options.screens ? createScreens(this.options.screens) : undefined;
    const interpreter = new Interpreter(context, { readableDsply: true, clock: this.options.clock, jobContext: { programName: path.basename(this.file), ...this.options.jobContext }, commitmentControl: this.options.commitmentControl, screens: screens && screens.factory });
    return { interpreter, screens };
  }

  // Exécute invoke(interpreter) sur un interpréteur neuf ; renvoie son résultat et les DSPLY
  run(invoke) {
    this.reset();
    const { interpreter, screens } = this.open();
    this.screens = screens;
    this.interpreter = interpreter;
    let result;
    try {
      result = invoke(interpreter);
    } finally {
      writeTrace(this.name, this.replayScreens); // même en cas d'échec : on veut revoir les écrans
    }
    if (screens && screens.remaining() > 0) {
      throw new Error(`scénario d'écrans : ${screens.remaining()} étape(s) non consommée(s)`);
    }
    return { result, output: displayed(interpreter) };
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
