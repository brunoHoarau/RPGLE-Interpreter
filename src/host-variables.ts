// Variables hôtes SQL résolues dans la portée courante du runtime
import { HostVariables } from './sql-engine';
import { Runtime } from './runtime';

export function hostVariables(runtime: Runtime): HostVariables {
  // :ds.champ désigne un champ de DS ; :nom une variable (ou un champ de DS non qualifiée)
  const split = (name: string): [string, string] | undefined => {
    const dot = name.indexOf('.');
    return dot < 0 ? undefined : [name.slice(0, dot), name.slice(dot + 1)];
  };
  return {
    get: name => {
      const parts = split(name);
      if (!parts) return runtime.lookup(name);
      return runtime.lookup(parts[0]) === undefined ? undefined : runtime.getField(parts[0], parts[1]);
    },
    set: (name, value) => {
      const parts = split(name);
      if (parts) runtime.setField(parts[0], parts[1], value);
      else runtime.setVariable(name, value);
    },
    type: name => runtime.getType(name),
    fields: name => runtime.getShape(name)?.fields.map(f => f.name),
  };
}
