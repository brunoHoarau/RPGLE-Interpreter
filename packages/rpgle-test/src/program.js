const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '../../../out');
const { Lexer } = require(path.join(OUT, 'lexer'));
const { Parser } = require(path.join(OUT, 'parser'));
const { Interpreter } = require(path.join(OUT, 'interpreter'));

const TEXT_TYPES = ['char', 'varchar', 'ucs2', 'varucs2', 'graph', 'vargraph'];
const defaultFor = dataType => (TEXT_TYPES.includes(dataType.typeName) ? '' : 0);
const isNumeric = dataType => !TEXT_TYPES.includes(dataType.typeName)
  && ['packed', 'zoned', 'int', 'uns', 'float', 'bindec'].includes(dataType.typeName);

class Program {
  constructor(file, options = {}) {
    this.file = path.resolve(process.cwd(), file);
    this.options = options;
    this.source = fs.readFileSync(this.file, 'utf8');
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
    const interpreter = new Interpreter(undefined, { readableDsply: true });
    const finals = interpreter.call(ast, args);
    const output = interpreter.state.runtime.getOutput()
      .filter(line => line.startsWith('[DSPLY'))
      .map(line => line.replace(/^\[DSPLY[^\]]*\]+ /, ''));
    const resultParams = {};
    declared.forEach((p, i) => { resultParams[p.name.toUpperCase()] = finals[i]; });
    return { params: resultParams, output };
  }
}

module.exports = { Program };
