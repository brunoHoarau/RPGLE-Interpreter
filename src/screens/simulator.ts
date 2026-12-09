// Simulateur d'écran : routine SPECIAL qui joue le rôle du poste 5250 (spec §3 ; sous-fichiers : spec sous-fichiers)
import type { DisplayFileDefinition, DisplayFormat } from './definition';
import { failCall } from './protocol';
import type { Screen, ScreenInput, SpecialCall, SpecialRoutine, Terminal } from './protocol';
import { AreaValue, decodeArea, encodeArea, indicatorsString, parseIndicators } from './area';
import { parseInput } from './input-values';
import { systemFields } from './definition-special';
import { active, blank, display, holds, ownRows, pageOfRrn, pageRows, perPage, shownConstants, shownFields, subfileScreen } from './composition';
import { missingFieldMessage, placeSubfile, stackWith, toScreenCoordinates, windowOf } from './window';
import { Subfile } from './subfile';
import type { SubfileState } from './subfile';
import { subfileCall } from './subfile-calls';
import { collectLines, commitLines } from './subfile-input';
import type { PendingLines } from './subfile-input';

interface Displayed {
  format: string;
  definition: DisplayFormat;
  values: Map<string, AreaValue>;      // toutes les zones (H, I à blanc et non affichées comprises)
  indicators: string;                  // indicateurs reçus au W
  fields: Screen['fields'];            // zones du format montrées
  constants: Screen['constants'];
  errors?: string[];                   // ERRMSG actifs à l'écriture
  lines: Set<number>;                  // lignes d'écran occupées (overlay)
  subfile?: { state: SubfileState; endActive: boolean };   // contrôle : page du sous-fichier montrée
}

// Saisies du READ en cours : valeurs du format lu et lignes du sous-fichier
interface Pending { shown: Displayed; values: Map<string, AreaValue>; lines: PendingLines }

type Accepted = { key?: string } | { message: string } | { continue: true };

export class ScreenSimulator implements SpecialRoutine {
  private displayed: Displayed[] = [];     // formats affichés, du plus ancien au dernier écrit
  private readonly subfiles = new Map<string, SubfileState>();

  constructor(private readonly file: string, private readonly definition: DisplayFileDefinition,
              private readonly terminal: Terminal, private readonly clock: () => Date = () => new Date()) {
    for (const format of Object.values(definition.formats)) {
      const control = format.control;
      if (!control) continue;
      this.subfiles.set(control.subfile, {
        name: control.subfile, format: definition.formats[control.subfile], control,
        sf: new Subfile(control.size, control.page, control.size > control.page), page: 1, folded: control.drop !== undefined,
      });
    }
  }

  call(p: SpecialCall): void {
    p.status = '0';
    p.error = 0;
    p.message = undefined;
    if (p.option === 'C') this.close();
    else if (p.option === 'W') this.write(p);
    else if (p.option === 'R') this.read(p);
    else if (p.option !== 'O') subfileCall(this.file, this.definition, this.subfiles, p);
  }

  private close(): void {
    this.displayed = [];
    for (const state of this.subfiles.values()) {
      state.sf.delete();
      state.lastRrn = undefined;
    }
  }

  private findFormat(name: string): [string, DisplayFormat] | undefined {
    const key = Object.keys(this.definition.formats).find(f => f.toUpperCase() === name.toUpperCase());
    return key === undefined ? undefined : [key, this.definition.formats[key]];
  }

  private refuseSubfileFormat(p: SpecialCall, op: string): boolean {
    const found = this.findFormat(p.format);
    if (!found?.[1].subfile) return false;
    failCall(p, `${op} ${found[0]} : ${found[0]} est un format sous-fichier : seuls WRITE, CHAIN, UPDATE et READC s'y appliquent`);
    return true;
  }

  private write(p: SpecialCall): void {
    const found = this.findFormat(p.format);
    if (!found) return failCall(p, `format ${p.format} inconnu dans le fichier écran ${this.file}`);
    if (this.refuseSubfileFormat(p, 'WRITE')) return;
    const [format, definition] = found;
    const sent = decodeArea(definition.fields, p.area);
    const flags = parseIndicators(p.indicators);
    const values = new Map<string, AreaValue>();
    for (const f of definition.fields) values.set(f.name, f.usage === 'I' ? blank(f) : sent.get(f.name)!);
    const placed = toScreenCoordinates(definition, [...shownFields(definition, values, flags), ...systemFields(definition, flags, this.clock())], shownConstants(definition, flags));
    const entry: Displayed = { format, definition, values, indicators: p.indicators, ...placed, lines: ownRows(definition) };
    const errors = (definition.errorMessages ?? []).filter(m => holds(m.condition, flags)).map(m => m.text);
    if (errors.length > 0) entry.errors = errors;
    if (definition.control && !this.writeControl(p, entry, flags)) return;
    if (definition.assume) return;   // ASSUME : ne change rien à l'écran
    this.displayed = stackWith(this.displayed, entry);
    this.terminal.show(this.compose());
  }

  // WRITE du contrôle : SFLDLT, SFLCLR, SFLINZ, puis affichage (SFLDSPCTL : le contrôle ; SFLDSP : la page). false : rien à montrer
  private writeControl(p: SpecialCall, entry: Displayed, flags: boolean[]): boolean {
    const control = entry.definition.control!;
    const state = this.subfiles.get(control.subfile)!;
    if (active(control.delete, flags)) state.sf.delete();
    if (active(control.clear, flags)) state.sf.clear();
    if (active(control.initialize, flags)) state.sf.initialize(() => new Map(state.format.fields.map(f => [f.name, blank(f)])));
    if (active(control.delete, flags) || active(control.clear, flags) || active(control.initialize, flags)) state.lastRrn = undefined;
    const showControl = active(control.displayControl, flags);
    const showPage = active(control.display, flags);
    if (!showControl && !showPage) return false;
    if (showPage && state.sf.count === 0) {
      failCall(p, `SFLDSP du format ${entry.format} : le sous-fichier ${state.name} est vide`);
      return false;
    }
    if (!showControl) {
      entry.fields = [];
      entry.constants = [];
      entry.lines = new Set();
    }
    if (showPage) {
      const rrn = control.recordNumber === undefined ? 0 : Number(entry.values.get(control.recordNumber));
      state.page = rrn >= 1 && rrn <= state.sf.count ? pageOfRrn(state, rrn) : 1;
      entry.subfile = { state, endActive: control.end !== undefined && active(control.end.condition, flags) };
      for (const row of pageRows(state)) entry.lines.add(row);
    }
    return true;
  }

  // Composition des formats affichés ; format = dernier écrit
  // pending : saisies en attente du READ en cours, visibles au réaffichage (pagination interne, message d'erreur)
  private compose(pending?: Pending, entries: Displayed[] = this.displayed): Screen {
    const last = entries[entries.length - 1];
    const screen: Screen = {
      file: this.file, format: last.format, formats: entries.map(d => d.format),
      fields: entries.flatMap(d => (pending && d === pending.shown ? typedFields(d, pending.values) : d.fields)),
      constants: entries.flatMap(d => d.constants),
    };
    if (last.errors) screen.errors = last.errors;
    if (last.definition.window) {   // fenêtre : ses seules zones, l'écran composé dessous à part
      screen.fields = pending && last === pending.shown ? typedFields(last, pending.values) : last.fields;
      screen.constants = last.constants;
      screen.window = windowOf(last.definition);
      if (last.subfile) screen.subfile = placeSubfile(last.definition, subfileScreen(last.subfile.state, last.subfile.endActive, pending?.shown === last ? pending.lines : undefined));
      if (entries.length > 1) screen.underlying = this.compose(pending, entries.slice(0, -1));
      return screen;
    }
    const entry = entries.find(d => d.subfile);
    if (entry) screen.subfile = subfileScreen(entry.subfile!.state, entry.subfile!.endActive, pending?.shown === entry ? pending.lines : undefined);
    return screen;
  }

  private read(p: SpecialCall): void {
    if (this.refuseSubfileFormat(p, 'READ')) return;
    const last = this.displayed[this.displayed.length - 1];
    if (!last) return failCall(p, `READ ${p.format} : aucun écran affiché`);
    const shown = this.displayed.find(d => d.format.toUpperCase() === p.format.toUpperCase());
    if (!shown) return failCall(p, `READ ${p.format} : le format affiché est ${this.displayed.map(d => d.format).join(', ')}`);
    if (shown !== last && last.definition.window) {
      return failCall(p, `READ ${p.format} : le format ${last.format} est une fenêtre affichée au-dessus ; le terminal voit la fenêtre, lisez ${last.format}`);
    }
    const control = shown.definition.control;
    const state = control ? this.subfiles.get(control.subfile)! : undefined;
    state?.sf.resetPosition();   // READC repart avant le rang 1
    const pending: Pending = { shown, values: new Map(shown.values), lines: new Map() as PendingLines };
    const cursor = control?.cursorRrn;
    if (cursor) pending.values.set(cursor, 0);
    let screen = this.compose(pending);
    for (;;) {
      const input = this.terminal.input(screen);
      const step = this.accept(shown, state, input, pending);
      if ('message' in step) {   // refus : réaffichage avec message, puis nouvelle saisie
        screen = { ...this.compose(pending), message: step.message };
        this.terminal.show(screen);
        continue;
      }
      if ('continue' in step) {  // pagination ou touche drop : le simulateur répond seul, saisies conservées
        screen = this.compose(pending);
        this.terminal.show(screen);
        continue;
      }
      if (step.key === undefined || !step.key.startsWith('CA')) {   // CA : AREA inchangée, rien n'est transmis
        p.area = encodeArea(shown.definition.fields, pending.values);
        if (state) commitLines(state, pending.lines);
      }
      p.indicators = this.responseIndicators(p.indicators, shown, step.key);
      p.key = input.key.toUpperCase();
      p.cursor = input.cursor;
      if (state) p.subfileCount = state.sf.count;
      return;
    }
  }

  // Une saisie : refus, réponse du simulateur (continue) ou retour au programme (key = touche déclarée, undefined = ENTER)
  private accept(shown: Displayed, state: SubfileState | undefined, input: ScreenInput,
                 pending: Pending): Accepted {
    const written = input.key.toUpperCase();
    const key = this.declaredKey(shown.definition, state, written);
    const paging = shown.subfile !== undefined && (written === 'PAGEDOWN' || written === 'PAGEUP');
    if (key === null && !paging) return { message: `Touche ${input.key} non autorisée` };
    if (key?.startsWith('CA')) return { key };   // CA : aucune saisie transmise, aucun contrôle de zone
    for (const name of Object.keys(input.fields)) {
      const field = shown.fields.find(f => f.name.toUpperCase() === name.toUpperCase());
      if (!field) return { message: missingFieldMessage(name, this.displayed.filter(d => d !== shown), shown.definition.window !== undefined) };
      if (field.usage === 'O') return { message: `Zone ${field.name} non saisissable` };
      const parsed = parseInput(shown.definition.fields.find(f => f.name === field.name)!, input.fields[name]);
      if ('message' in parsed) return parsed;
      pending.values.set(field.name, parsed.value);
    }
    if (input.lines) {
      const message = collectLines(shown.subfile?.state, input.lines, pending.lines);
      if (message !== undefined) return { message };
      const cursor = state?.control.cursorRrn;
      if (cursor && input.lines.length > 0) pending.values.set(cursor, input.lines[input.lines.length - 1].rrn);
      // comme l'opérateur qui pagine jusqu'à chaque ligne : la page affichée à la fin est celle de la dernière ligne saisie
      for (const { rrn } of input.lines) {
        if (state && pageOfRrn(state, rrn) !== state.page) {
          state.page = pageOfRrn(state, rrn);
          this.terminal.show(this.compose(pending));
        }
      }
    }
    if (state && key !== undefined && key === state.control.drop) {
      const first = (state.page - 1) * perPage(state) + 1;
      state.folded = !state.folded;
      state.page = pageOfRrn(state, first);
      return { continue: true };
    }
    if (paging && state) {
      const down = written === 'PAGEDOWN';
      const inRange = down ? state.page * perPage(state) < state.sf.count : state.page > 1;
      if (inRange) {
        state.page += down ? 1 : -1;
        return { continue: true };
      }
      if (shown.subfile!.endActive) return { message: `${down ? 'fin' : 'début'} du sous-fichier` };
      if (key === null) return { message: `Touche ${input.key} non autorisée` };
    }
    return { key: key ?? undefined };
  }

  // ENTER -> undefined ; touche déclarée (CA03, CF05, PAGEUP...) ; null si non autorisée.
  // CAnn et CFnn ne coexistent pas pour un même nn (refusé au chargement de displays.json).
  private declaredKey(format: DisplayFormat, state: SubfileState | undefined, written: string): string | undefined | null {
    const key = written;
    if (key === 'ENTER') return undefined;
    const m = /^F(\d{1,2})$/.exec(key);
    const nn = m ? m[1].padStart(2, '0') : '';
    const candidates = m ? [`CA${nn}`, `CF${nn}`] : key === 'PAGEUP' || key === 'PAGEDOWN' ? [key] : [];
    return candidates.find(c => format.keys.has(c) || this.definition.keys.has(c) || c === state?.control.drop) ?? null;
  }

  // Indicateurs reçus au R (valeurs du programme à cet instant), réponse à 0, puis celui de la touche à 1
  private responseIndicators(received: string, shown: Displayed, key: string | undefined): string {
    const flags = parseIndicators(received);
    const maps = [shown.definition.keys, this.definition.keys];
    for (const map of maps) for (const n of map.values()) if (n !== null) flags[n] = false;
    const pressed = key === undefined ? undefined : maps.map(m => m.get(key)).find(n => n !== undefined);
    if (typeof pressed === 'number') flags[pressed] = true;
    return indicatorsString(n => flags[n]);
  }
}

// Zones du format lu avec les valeurs saisies à la place des valeurs écrites
function typedFields(shown: Displayed, values: Map<string, AreaValue>): Screen['fields'] {
  return shown.fields.map(f => {
    const definition = shown.definition.fields.find(d => d.name === f.name);
    return definition ? { ...f, value: display(definition, values.get(f.name)!) } : f;
  });
}
