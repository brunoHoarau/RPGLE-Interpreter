const { convertArgs } = require('./params');

// Résout la procédure et convertit les paramètres (erreurs avant toute exécution) ;
// renvoie une fonction (interpreter) => { value, params }
function prepareCall(ast, name, params) {
  const procedures = ast.body.filter(node => node.type === 'Procedure');
  const proc = procedures.find(p => p.name.toUpperCase() === name.toUpperCase());
  if (!proc) {
    const known = procedures.map(p => p.name.toUpperCase()).join(', ') || 'aucune';
    throw new Error(`procédure ${name.toUpperCase()} inconnue (procédures du programme : ${known})`);
  }
  const declared = proc.parameters ?? [];
  const args = convertArgs(declared, params);
  return interpreter => {
    const result = interpreter.callProc(ast, proc.name, args);
    const resultParams = {};
    declared.forEach((p, i) => { resultParams[p.name.toUpperCase()] = result.params[i]; });
    return { value: result.value, params: resultParams };
  };
}

// Appel isolé d'une procédure : un Interpreter neuf par call, libéré par finish()
class ProcedureHandle {
  constructor(program, name) {
    this.program = program;
    this.name = name;
  }

  async call(params = {}) {
    this.program.reset();
    const ast = this.program.parse();
    const invoke = prepareCall(ast, this.name, params);
    const { result, output } = this.program.run(interpreter => {
      try {
        return invoke(interpreter);
      } finally {
        interpreter.finish();
      }
    });
    return { ...result, output };
  }
}

module.exports = { ProcedureHandle, prepareCall };
