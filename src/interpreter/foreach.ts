import { isDataStructure, checkAssignable } from '../datatypes';
import { NotSupportedError, incompatibleTypes } from '../errors';
import { runIteration } from './control-flow';
import { sameLayout } from './ds-assign';
import { assignTo } from './statements';
import { InterpreterState } from './state';
import { subarrRange } from './array-ops';
import { tempArray } from './temp-array';

// FOR-EACH item IN tableau : le nombre d'éléments est lu au départ ; chaque élément est copié dans item
// (scalaire : contrôle puis coercition vers le type de item ; DS : même disposition exigée). item garde le dernier élément.
export function executeForEach(s: InterpreterState, node: any): void {
  const { item, source } = node;
  if (node.list) return forEachTemp(s, node);
  const itemIsDs = !item.includes('.') && isDataStructure(s.runtime.lookup(item));
  if (itemIsDs !== s.runtime.isDsArray(source)) {
    throw incompatibleTypes(`FOR-EACH ${item.toUpperCase()} IN ${source.toUpperCase()}`);
  }
  const to = itemIsDs ? s.runtime.getShape(item) : undefined;
  const from = itemIsDs ? s.runtime.getShape(source) : undefined;
  if (itemIsDs && (!to || !from || !sameLayout(to, from))) {
    throw new NotSupportedError(`FOR-EACH ${item.toUpperCase()} IN ${source.toUpperCase()} : ${source.toUpperCase()} n'a pas la même disposition (types des sous-zones, copie d'octets non simulée)`);
  }
  const [first, last] = subarrRange(s, source, node.start, node.count);
  for (let i = first; i <= last; i++) {
    if (to && from) {
      const values = from.fields.map(f => s.runtime.getElementField(source, i, f.name));
      to.fields.forEach((f, j) => s.runtime.setField(item, f.name, values[j]));
    } else {
      const value = s.runtime.getElement(source, i);
      checkAssignable(value, s.runtime.getType(item), item, false);
      assignTo(s, item, value);
    }
    if (!runIteration(s, node.body)) return;
  }
}

// FOR-EACH item IN %SPLIT(...) / %LIST(...) : le tableau temporaire est calculé une fois au départ
function forEachTemp(s: InterpreterState, node: any): void {
  const { item } = node;
  if (!item.includes('.') && isDataStructure(s.runtime.lookup(item))) {
    throw incompatibleTypes(`FOR-EACH ${item.toUpperCase()} IN ${node.list.value.name.toUpperCase()}`);
  }
  for (const value of tempArray(s, node.list)) {
    checkAssignable(value, s.runtime.getType(item), item, false);
    assignTo(s, item, value);
    if (!runIteration(s, node.body)) return;
  }
}
