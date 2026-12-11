// Nom qualifié « ds.champ » ou « ds.groupe.champ » (sous-zone DS imbriquée) : le propriétaire est avant le premier point, le champ aplati est le reste
// (undefined pour un nom sans point)
export function splitQualified(name: string): [string, string | undefined] {
  const dot = name.indexOf('.');
  return dot < 0 ? [name, undefined] : [name.slice(0, dot), name.slice(dot + 1)];
}
