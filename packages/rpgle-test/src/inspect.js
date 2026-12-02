const { callsOf, procedureCallsOf } = require('./context');

// Lecture de l'état d'un interpréteur (this.interpreter, this.mockNames, this.stubNames) : partagée par Program et Session
class Inspectable {
  // Paramètres de chaque appel du bouchon
  calls(name) {
    if (this.stubNames.includes(name.toUpperCase())) {
      return procedureCallsOf(this.interpreter ? this.interpreter.procedureCalls : [], name);
    }
    if (!this.mockNames.includes(name.toUpperCase())) {
      throw new Error(`bouchon ${name} inconnu : déclarez-le dans programs (programme appelé) ou procedures (procédure du programme)`);
    }
    return callsOf(this.interpreter ? this.interpreter.mockCalls : [], name);
  }

  // Lignes courantes d'une table
  table(name) {
    const table = this.interpreter && this.interpreter.tables[name.toUpperCase()];
    if (!table) throw new Error('table ' + name + ' inconnue');
    return table.data;
  }

  // Valeur d'une variable du programme
  variable(name) {
    if (!this.interpreter) {
      throw new Error(`variable ${name.toUpperCase()} : lecture impossible avant le premier call`);
    }
    const value = this.interpreter.runtime.lookup(name);
    if (value === undefined) throw new Error(`variable ${name.toUpperCase()} inconnue`);
    return value;
  }
}

// Lignes DSPLY lisibles du journal de sortie d'un interpréteur
function displayed(interpreter) {
  return interpreter.runtime.getOutput()
    .filter(line => line.startsWith('[DSPLY'))
    .map(line => line.replace(/^\[DSPLY[^\]]*\]+ /, ''));
}

module.exports = { Inspectable, displayed };
