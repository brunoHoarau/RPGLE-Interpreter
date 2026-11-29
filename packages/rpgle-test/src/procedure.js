const { convertArgs } = require('./params');

// Appel isolé d'une procédure : un Interpreter neuf par call, libéré par finish()
class ProcedureHandle {
  constructor(program, name) {
    this.program = program;
    this.name = name;
  }

  async call(params = {}) {
    this.program.reset();
    const ast = this.program.parse();
    const procedures = ast.body.filter(node => node.type === 'Procedure');
    const proc = procedures.find(p => p.name.toUpperCase() === this.name.toUpperCase());
    if (!proc) {
      const known = procedures.map(p => p.name.toUpperCase()).join(', ') || 'aucune';
      throw new Error(`procédure ${this.name.toUpperCase()} inconnue (procédures du programme : ${known})`);
    }
    const declared = proc.parameters ?? [];
    const args = convertArgs(declared, params);
    const { result, output } = this.program.run(interpreter => {
      try {
        return interpreter.callProc(ast, proc.name, args);
      } finally {
        interpreter.finish();
      }
    });
    const resultParams = {};
    declared.forEach((p, i) => { resultParams[p.name.toUpperCase()] = result.params[i]; });
    return { value: result.value, params: resultParams, output };
  }
}

module.exports = { ProcedureHandle };
