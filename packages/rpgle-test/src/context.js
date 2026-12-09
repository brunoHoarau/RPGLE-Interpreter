const path = require('path');

const { loadContextFromFolder } = require(path.join(__dirname, '../../../out/context'));

// Raccourci { returns, set } = un cas unique sans "when" ; un ProgramMock complet ({ calls }) passe tel quel
const MOCK_KEYS = 'returns, set, calls';

function normalizeProgram(name, mock) {
  if (mock && Array.isArray(mock.calls)) return mock;
  const keys = Object.keys(mock ?? {});
  const unknown = keys.find(k => k !== 'returns' && k !== 'set');
  if (unknown !== undefined) throw new Error(`bouchon ${name} : clé inconnue "${unknown}" (clés acceptées : ${MOCK_KEYS})`);
  if (keys.length === 0) throw new Error(`bouchon ${name} : vide (clés acceptées : ${MOCK_KEYS})`);
  const testCase = {};
  if (mock && mock.set !== undefined) testCase.set = mock.set;
  if (mock && mock.returns !== undefined) testCase.return = mock.returns;
  return { calls: [testCase] };
}

// Construit un ExecutionContext neuf : dossier de contexte, surchargé par tables/programs (copie profonde)
function buildContext(options = {}) {
  const context = options.context
    ? loadContextFromFolder(path.resolve(process.cwd(), options.context))
    : { tables: {}, programs: {}, displays: {} };
  for (const warning of context.warnings ?? []) console.warn(`Avertissement : ${warning}`);
  for (const [name, table] of Object.entries(structuredClone(options.tables ?? {}))) {
    context.tables[name.toUpperCase()] = table;
  }
  for (const [name, mock] of Object.entries(options.programs ?? {})) {
    context.programs[name.toUpperCase()] = normalizeProgram(name, mock);
  }
  context.procedureStubs = {};
  for (const [name, stub] of Object.entries(options.procedures ?? {})) {
    if (typeof stub !== 'function') throw new Error(`bouchon de procédure ${name} : une fonction est attendue (reçoit les paramètres { NOM: valeur })`);
    context.procedureStubs[name.toUpperCase()] = stub;
  }
  return context;
}

// Paramètres de chaque appel du bouchon : objet nom -> valeur
function callsOf(mockCalls, name) {
  return mockCalls
    .filter(call => call.program.toUpperCase() === name.toUpperCase())
    .map(call => Object.fromEntries(call.args.map(arg => [arg.name.toUpperCase(), arg.value])));
}

// Paramètres de chaque appel d'une procédure bouchonnée : objet NOM -> valeur
function procedureCallsOf(journal, name) {
  return journal
    .filter(call => call.procedure.toUpperCase() === name.toUpperCase())
    .map(call => Object.fromEntries(call.args.map(arg => [arg.name.toUpperCase(), arg.value])));
}

module.exports = { buildContext, callsOf, procedureCallsOf };
