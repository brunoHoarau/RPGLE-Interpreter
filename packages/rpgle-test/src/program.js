const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '../../../out');
const { Lexer } = require(path.join(OUT, 'lexer'));
const { Parser } = require(path.join(OUT, 'parser'));
const { Interpreter } = require(path.join(OUT, 'interpreter'));

const { buildContext, callsOf } = require('./context');

const TEXT_TYPES = ['char', 'varchar', 'ucs2', 'varucs2', 'graph', 'vargraph'];
const defaultFor = dataType => (TEXT_TYPES.includes(dataType.typeName) ? '' : 0);
const isNumeric = dataType => !TEXT_TYPES.includes(dataType.typeName)
  && ['packed', 'zoned', 'int', 'uns', 'float', 'bindec'].includes(dataType.typeName);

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

  // Lignes courantes d'une table après le dernier call
  table(name) {
    const table = this.interpreter && this.interpreter.tables[name.toUpperCase()];
    if (!table) throw new Error('table ' + name + ' inconnue');
    return table.data;
  }

  async call(params = {}) {
    const ast = new Parser(new Lexer(this.source).tokenize()).parse();
    const declared = ast.parameters ?? [];
    for (const name of Object.keys(params)) {
      if (!declared.some(p => p.name.toUpperCase() === name.toUpperCase())) {
        throw new Error(`paramètre ${name} inconnu`);
      }
    }
    const args = declared.map(p => {
      const key = Object.keys(params).find(k => k.toUpperCase() === p.name.toUpperCase());
      if (key === undefined) return defaultFor(p.dataType);
      const value = params[key];
      return isNumeric(p.dataType) && typeof value === 'string' ? Number(value) : value;
    });
    const interpreter = new Interpreter(buildContext(this.options), { readableDsply: true });
    this.interpreter = interpreter;
    const finals = interpreter.call(ast, args);
    const output = interpreter.runtime.getOutput()
      .filter(line => line.startsWith('[DSPLY'))
      .map(line => line.replace(/^\[DSPLY[^\]]*\]+ /, ''));
    const resultParams = {};
    declared.forEach((p, i) => { resultParams[p.name.toUpperCase()] = finals[i]; });
    return { params: resultParams, output };
  }
}

module.exports = { Program };
