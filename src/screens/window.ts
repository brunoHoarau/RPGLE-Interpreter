// Fenêtres 5250 : pile des formats affichés, coordonnées d'écran, écran dessous, zones lisibles
import type { DisplayFormat } from './definition';
import type { Screen, ScreenSubfile } from './protocol';

interface Stacked { format: string; definition: DisplayFormat; fields: Screen['fields']; constants: Screen['constants']; lines: Set<number> }

// Zones et constantes d'un format fenêtre : positions relatives (1-based) -> positions d'écran
export function toScreenCoordinates(definition: DisplayFormat, fields: Screen['fields'], constants: Screen['constants']):
    { fields: Screen['fields']; constants: Screen['constants'] } {
  const w = definition.window;
  if (!w) return { fields, constants };
  return {
    fields: fields.map(x => ({ ...x, row: w.row + x.row - 1, col: w.col + x.col - 1 })),
    constants: constants.map(c => ({ ...c, row: w.row + c.row - 1, col: w.col + c.col - 1 })),
  };
}

// Page de sous-fichier d'un contrôle fenêtre : zones des enregistrements relatives à la fenêtre du contrôle -> positions d'écran
export function placeSubfile(control: DisplayFormat, page: ScreenSubfile): ScreenSubfile {
  return { ...page, rows: page.rows.map(r => ({ ...r, fields: toScreenCoordinates(control, r.fields, []).fields })) };
}

// Pile après l'écriture d'un format (non ASSUME) : fenêtre empilée ; plein écran efface tout ; OVERLAY ferme les fenêtres
export function stackWith<T extends Stacked>(stack: T[], entry: T): T[] {
  const d = entry.definition;
  if (d.window) return [...stack.filter(s => s.format !== entry.format), entry];
  if (!d.overlay) return [entry];
  const sharesRow = (a: Set<number>, b: Set<number>) => [...a].some(row => b.has(row));
  return [...stack.filter(s => !s.definition.window && s.format !== entry.format && !sharesRow(s.lines, entry.lines)), entry];
}

// Géométrie et titre portés par l'écran d'une fenêtre
export function windowOf(definition: DisplayFormat): Screen['window'] {
  const w = definition.window;
  if (!w) return undefined;
  const border = w.border && (w.border.color !== undefined || w.border.attributes.length > 0)
    ? { border: { ...(w.border.color !== undefined ? { color: w.border.color } : {}), ...(w.border.attributes.length > 0 ? { attrs: w.border.attributes } : {}) } } : {};
  return { row: w.row, col: w.col, height: w.height, width: w.width, ...(w.title !== undefined ? { title: w.title } : {}), ...border };
}

// Message de refus d'une saisie sur une zone absente du format lu : dessous une fenêtre, ou inconnue
export function missingFieldMessage(name: string, below: Stacked[], inWindow: boolean): string {
  const under = !inWindow ? undefined : below.find(s => s.fields.some(x => x.name.toUpperCase() === name.toUpperCase()));
  return under
    ? `Zone ${name} dessous la fenêtre (format ${under.format}) : seules les zones de la fenêtre sont saisissables`
    : `Zone ${name} inconnue ou non affichée`;
}
