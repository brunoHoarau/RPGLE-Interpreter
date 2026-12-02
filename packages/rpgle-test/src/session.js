const { Inspectable, displayed } = require('./inspect');
const { prepareCall } = require('./procedure');
const { writeTrace } = require('./trace');

// Procédure d'une session : appelle sur l'état partagé de la session
class SessionProcedure {
  constructor(session, name) {
    this.session = session;
    this.name = name;
  }

  async call(params = {}) {
    return this.session.invoke(this.name, params);
  }
}

// Plusieurs appels de procédures sur un seul interpréteur et un seul contexte : l'état est conservé
class Session extends Inspectable {
  constructor(program) {
    super();
    this.program = program;
    this.mockNames = program.mockNames;
    this.stubNames = program.stubNames;
    this.ast = program.parse();
    const { interpreter, screens } = program.open();
    this.interpreter = interpreter;
    this.screens = screens;
    this.closed = false;
  }

  proc(name) {
    return new SessionProcedure(this, name);
  }

  get output() {
    return displayed(this.interpreter);
  }

  variable(name) {
    if (!this.interpreter.initialized) {
      throw new Error(`variable ${name.toUpperCase()} : lecture impossible avant le premier call`);
    }
    return super.variable(name);
  }

  invoke(name, params) {
    if (this.closed) throw new Error('session fermée : ouvrez-en une nouvelle avec pgm.session()');
    const before = this.output.length;
    const result = prepareCall(this.ast, name, params)(this.interpreter);
    return { ...result, output: this.output.slice(before) };
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.interpreter.finish();
    } finally {
      writeTrace(this.program.name, this.screens ? [...this.screens.replay] : []);
    }
  }
}

module.exports = { Session };
