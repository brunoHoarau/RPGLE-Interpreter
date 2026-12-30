// Corpus : tous les SELECT des tests (exec sql select ... ; declare c cursor for select ...) passent par l'analyseur d'instructions.
// Chacun doit donner un arbre ou un refus explicite (NotSupportedError / SqlError), jamais une erreur technique.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseSelect } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'select-parse'));
const { parseFullselect } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'select-parse-setop'));
const { NotSupportedError } = require(path.join(__dirname, '..', 'out', 'errors'));
const { SqlError } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'types'));

function corpus() {
  const found = new Set();
  for (const file of fs.readdirSync(__dirname).filter(n => n.endsWith('.test.js') && n !== 'sql-select-ast-corpus.test.js')) {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
    for (const m of source.matchAll(/exec\s+sql\s+([^;`]+?)\s*;/gi)) {
      const sql = m[1].replace(/\s+/g, ' ').trim();
      if (sql.includes('${')) continue;
      const cursor = /^declare\s+\w+\s+cursor\s+for\s+(select\b.*)$/i.exec(sql);
      if (cursor) found.add(cursor[1]);
      else if (/^select\b/i.test(sql)) found.add(sql);
    }
  }
  return [...found];
}

// Constructions que l'ancien chemin refuse aussi (ou que l'arbre refuse par choix) : refus attendu, avec le début du libellé
const EXPECTED_REFUSALS = [
  'FOR UPDATE (mise à jour positionnée)',   // test unsupported : curseur FOR UPDATE
  "ORDER BY 'name nulls first'",            // NULLS FIRST / LAST refusé par l'ancien chemin aussi
  "Clause 'optimize for x rows'",           // OPTIMIZE FOR sans nombre : refus de l'ancien chemin
  "Clause 'with zz'",                       // niveau d'isolation inconnu : refus de l'ancien chemin
  'Table dérivée sans nom de corrélation',  // obligatoire dans Db2 for i
];
// Colonnes nommées comme un registre spécial (DATE, USER) : l'appelant fournit les noms de colonnes connus
const SPECIAL_COLUMNS = new Set(['DATE', 'USER']);

test('corpus des SELECT des tests : arbre ou refus explicite, jamais une erreur technique', () => {
  const queries = corpus();
  assert.ok(queries.length > 100, `corpus trop petit : ${queries.length}`);
  const trees = [];
  const refusals = [];
  for (const sql of queries) {
    try {
      // Fullselect (UNION, INTERSECT, EXCEPT) : arbre de select-parse-setop.ts, dont chaque opérande passe par parseSelect
      if (/^\(|\b(union|intersect|except)\b/i.test(sql) && parseFullselect(sql)) { trees.push(sql); continue; }
      const stmt = parseSelect(sql, SPECIAL_COLUMNS);
      assert.ok(stmt.items.length > 0 && stmt.from, sql);
      trees.push(sql);
    } catch (error) {
      assert.ok(error instanceof NotSupportedError || error instanceof SqlError, `${sql} : ${error && error.stack}`);
      refusals.push(`${sql}  =>  ${error.message}`);
    }
  }
  if (process.env.CORPUS_REPORT) console.log(`corpus : ${queries.length} requêtes, ${trees.length} arbres, ${refusals.length} refus\n${refusals.join('\n')}`);
  assert.deepEqual(refusals.filter(r => !EXPECTED_REFUSALS.some(prefix => r.includes(prefix))), []);
});
