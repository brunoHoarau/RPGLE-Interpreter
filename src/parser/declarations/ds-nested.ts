// Sous-zones DS imbriquées : DCL-DS ... END-DS ou sous-zone LIKEDS(modèle) dans une DS qualifiée en format libre.
// La sous-zone est aplatie à l'analyse : ses champs deviennent des champs du parent nommés « groupe.champ » (positions relatives au groupe),
// ce qui donne l'accès qualifié parent.groupe.champ et la disposition en octets du parent.
// NON IMPLÉMENTÉ : DIM sur la sous-zone, OVERLAY / POS dans une sous-zone, mots-clés de DCL-DS (INZ, ALIGN…), le groupe entier comme opérande
// (affectation parent.groupe = ds, passage en paramètre, CLEAR, %SIZE).
import { Token, TokenType, DataTypeNode, ExpressionNode } from '../../types';
import { byteLength } from '../../datatypes';
import { ParserState } from '../state';
import { unsupported } from '../constants';
import { parseLikeDs } from './ds-like';
import { parseDeclarationKeywords, parseDataType } from './keywords';

export interface GroupField { name: string; dataType: DataTypeNode; initialValue?: ExpressionNode; start: number }

const sizeOf = (fields: GroupField[]): number => fields.reduce((end, f) => Math.max(end, f.start - 1 + byteLength(f.dataType)), 0);

// Champs d'un groupe, préfixés du nom du groupe et décalés à l'octet « origin » (1-based) du parent
export function placeGroup(group: GroupField[], origin: number): GroupField[] {
  return group.map(f => ({ ...f, start: origin + f.start - 1 }));
}
export const groupSize = sizeOf;

// Après le nom du champ, au mot LIKEDS : la sous-zone prend les champs du modèle (déjà déclaré)
export function likedsGroup(p: ParserState, fieldName: string): GroupField[] {
  const keyword = p.advance();
  const like = parseLikeDs(p, keyword);
  const source = p.dsInfo.get(like.name.toLowerCase())!;
  if (source.fromFile) throw unsupported(`Sous-zone ${fieldName.toUpperCase()} LIKEDS(${like.name.toUpperCase()}) : modèle dont les champs viennent d'un fichier (EXTNAME, LIKEREC)`, keyword);
  if (!p.check(TokenType.SEMICOLON)) throw unsupported(`Mot-clé ${p.peek().value.toUpperCase()} après LIKEDS sur la sous-zone ${fieldName.toUpperCase()} (DIM, INZ...)`, p.peek());
  p.expect(TokenType.SEMICOLON);
  let next = 1;
  return source.fields.map(f => {
    const start = f.start ?? next;
    next = start + byteLength(f.dataType);
    return { name: `${fieldName}.${f.name}`, dataType: f.dataType, start };
  });
}

// Au mot DCL-DS d'une sous-zone : lit jusqu'à END-DS ; champs nommés « groupe.champ »
export function nestedGroup(p: ParserState): GroupField[] {
  p.expect(TokenType.DCL_DS);
  const nameToken = p.expectName();
  const name = nameToken.value;
  if (!p.check(TokenType.SEMICOLON)) throw unsupported(`Mot-clé ${p.peek().value.toUpperCase()} sur la sous-zone DS ${name.toUpperCase()}`, p.peek());
  p.expect(TokenType.SEMICOLON);
  const fields: GroupField[] = [];
  let next = 1;
  const add = (group: GroupField[]) => {
    for (const f of placeGroup(group, next)) fields.push({ ...f, name: `${name}.${f.name}` });
    next += sizeOf(group);
  };
  while (!p.check(TokenType.END_DS) && !p.isAtEnd()) {
    if (p.check(TokenType.DCL_DS)) { add(nestedGroup(p)); continue; }
    const fieldToken: Token = p.peek();
    const fieldName = p.expectName().value;
    if (p.check(TokenType.IDENTIFIER) && /^likeds$/i.test(p.peek().value)) { add(likedsGroup(p, fieldName)); continue; }
    const dataType = parseDataType(p);
    const position: { pos?: number; overlay?: { target: string; pos?: number | '*next' } } = {};
    const initialValue = parseDeclarationKeywords(p, 'champ de DS', dataType, position, fieldName);
    p.expect(TokenType.SEMICOLON);
    if (position.pos !== undefined || position.overlay) throw unsupported(`POS ou OVERLAY sur la sous-zone ${fieldName.toUpperCase()} d'une DS imbriquée`, fieldToken);
    fields.push({ name: `${name}.${fieldName}`, dataType, initialValue, start: next });
    next += byteLength(dataType);
  }
  p.expect(TokenType.END_DS);
  p.skipToSemicolon();   // END-DS peut répéter le nom
  return fields;
}

// Noms « ds.groupe » (en minuscules) des sous-zones DS imbriquées du programme, dont l'usage comme opérande entier est refusé
export function rememberGroups(p: ParserState, owner: string, fields: GroupField[]): void {
  for (const f of fields) {
    const parts = f.name.split('.');
    for (let i = 1; i < parts.length; i++) p.dsGroups.add(`${owner}.${parts.slice(0, i).join('.')}`.toLowerCase());
  }
}

// Un modèle (TEMPLATE) ne sert qu'à LIKEDS, LIKE et %SIZE (réf. ILE RPG : TEMPLATE)
export function refuseTemplate(p: ParserState, name: string, token: Token): void {
  if (!p.templateOk && p.templateDs.has(name.split('.')[0].toLowerCase())) {
    throw new Error(`${name.toUpperCase()} est une structure de données TEMPLATE : elle ne sert qu'à définir d'autres données (LIKEDS, LIKE, %SIZE), pas de variable (ligne ${token.line})`);
  }
}

export function refuseGroup(p: ParserState, name: string, token: Token): void {
  if (p.dsGroups.has(name.toLowerCase())) throw unsupported(`La sous-zone DS imbriquée ${name.toUpperCase()} comme opérande entier (affectation, CLEAR, RESET, %SIZE, paramètre) : seules ses sous-zones sont`, token);
}
