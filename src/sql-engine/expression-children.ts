import type { SqlExpr } from './expression';

// Sous-expressions directes d'un nœud (pour parcourir l'arbre)
export function childrenOf(e: SqlExpr): SqlExpr[] {
  switch (e.kind) {
    case 'unary': case 'not': case 'isNull': case 'truthTest': case 'labeled': return [e.operand];
    case 'binary': case 'distinct': return [e.left, e.right];
    case 'call': return e.trimChar ? [...e.args, e.trimChar] : e.args;
    case 'like': return e.escape ? [e.operand, e.pattern, e.escape] : [e.operand, e.pattern];
    case 'in': return [e.operand, ...e.list];
    case 'row': return e.items;
    case 'rowCompare': return [...e.left, ...e.right];
    case 'rowIn': return [...e.items, ...e.rows.flat()];
    case 'quantified': return [e.left];
    case 'between': return [e.operand, e.low, e.high];
    case 'case': return [...(e.operand ? [e.operand] : []), ...e.whens.flatMap(w => [w.when, w.then]), ...(e.else ? [e.else] : [])];
    default: return [];
  }
}
