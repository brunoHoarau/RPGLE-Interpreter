// Membres d'un fichier (EXTMBR) : sélection à la déclaration (littéral) ou à l'OPEN (variable), *ALL, nom du membre courant
import { TableDefinition } from '../../context';
import { RpgError } from '../../errors';
import { InterpreterState, FileState } from '../state';

export interface MemberSelection {
  provider: () => any[];          // lignes du membre (ou de tous les membres pour *ALL)
  names: string[];                // membres de la table dans l'ordre de création
  all: boolean;
  current: string;                // nom du membre ouvert (premier membre pour *ALL avant toute lecture)
  owners?: Map<any, string>;      // *ALL : ligne -> membre
}

// Membre demandé -> lignes ; fail construit l'erreur (déclaration : Error ; OPEN : RpgError 01217)
export function selectMember(table: TableDefinition, dataName: string, name: string, member: string | undefined,
                             fail: (message: string) => Error): MemberSelection {
  const names = Object.keys(table.members ?? {});
  const all = names.length > 0 ? names : [dataName];
  if (member === undefined || member === '*FIRST') return { provider: () => table.data, names: all, all: false, current: all[0] };
  if (member === '*ALL') {
    if (names.length === 0) return { provider: () => table.data, names: all, all: true, current: all[0], owners: new Map(table.data.map(row => [row, all[0]])) };
    const owners = new Map<any, string>();
    const rows: any[] = [];
    for (const n of names) for (const row of table.members![n]) { rows.push(row); owners.set(row, n); }
    return { provider: () => rows, names, all: true, current: names[0], owners };
  }
  if (names.length === 0) throw fail(`Fichier ${name} : EXTMBR('${member}') mais ${dataName} n'a aucun membre déclaré ("members" dans context/tables.json)`);
  if (!names.includes(member)) throw fail(`Fichier ${name} : membre ${member} absent de ${dataName} (membres déclarés : ${names.join(', ')})`);
  return { provider: member === names[0] ? () => table.data : () => table.members![member], names, all: false, current: member };
}

// OPEN d'un fichier EXTMBR(variable) : lit la variable, choisit le membre (un nom inconnu = statut 01217)
export function openMember(s: InterpreterState, state: FileState): void {
  const m = state.member;
  if (!m?.variable) return;
  if (!s.runtime.hasVariable(m.variable)) throw new Error(`Fichier ${state.name} : EXTMBR(${m.variable}) : variable non déclarée`);
  const value = s.runtime.getVariable(m.variable);
  if (typeof value !== 'string') throw new Error(`Fichier ${state.name} : EXTMBR(${m.variable}) : une variable caractère est attendue`);
  const wanted = value.replace(/ +$/, '');
  if (wanted === '') throw new Error(`Fichier ${state.name} : EXTMBR(${m.variable}) : nom de membre vide à l'OPEN`);
  const member = wanted.startsWith('*') ? wanted.toUpperCase() : wanted;
  if (member === '*ALL' && state.file.keyed) throw new Error(`Fichier ${state.name} : EXTMBR(*ALL) avec KEYED : les accès par clé ne traversent pas les membres`);
  m.selection = selectMember(m.table, m.tableName, state.name, member, message => new RpgError(1217, `${message} (RNX1217)`));
  m.holder.provider = m.selection.provider;
}

// Nom du membre de l'enregistrement courant (INFDS POS(129)), sur 10 caractères
export function currentMemberName(state: FileState): string {
  const m = state.member;
  const name = m ? (m.selection.all && state.file.last ? m.selection.owners?.get(state.file.last.row) ?? m.selection.current : m.selection.current) : state.name;
  return name.slice(0, 10).padEnd(10, ' ');
}
