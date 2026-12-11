// Mot-clé DTAARA d'un champ (DCL-S) ou d'une structure de données (DCL-DS)
import { DataTypeNode, DataAreaInfo, TokenType } from '../../types';
import { ParserState } from '../state';
import { unsupported } from '../constants';

const TYPES = ['char', 'packed', 'zoned'];

// Nom externe : bibliothèque ignorée (le contexte indexe les data areas par leur seul nom), majuscules
export const externalName = (text: string): string => text.slice(text.lastIndexOf('/') + 1).trim().toUpperCase();

// Appelé après le mot DTAARA : DTAARA, DTAARA(nom) ; pour une DS : DTAARA({*AUTO} {: *USRCTL} {: nom}) ; nom en dernier
export function parseDtaara(p: ParserState, varName: string, dataType: DataTypeNode | undefined, token: { line: number }): DataAreaInfo {
  if (dataType && !TYPES.includes(dataType.typeName)) {
    throw unsupported(`DTAARA sur le type ${dataType.typeName.toUpperCase()} de ${varName.toUpperCase()} (seuls CHAR, PACKED et ZONED, ou une DS de zones CHAR)`, p.peek());
  }
  const isDs = dataType === undefined;
  const info: DataAreaInfo = { name: varName.toUpperCase(), auto: false, usrctl: false };
  if (!p.check(TokenType.LPAREN)) {
    info.usrctl = true;
    return info;
  }
  p.advance();
  let named = false;
  while (!p.check(TokenType.RPAREN) && !p.isAtEnd()) {
    if (named) throw new Error(`DTAARA de ${varName.toUpperCase()} : le nom doit être le dernier paramètre (ligne ${token.line})`);
    const arg = p.advance();
    const word = arg.value.toLowerCase();
    if (isDs && word === '*auto') info.auto = true;
    else if (isDs && word === '*usrctl') info.usrctl = true;
    else if (word === '*lda') { info.name = '*LDA'; named = true; }
    else if (word === '*pda') throw unsupported('DTAARA(*PDA)', arg);
    else if (arg.type === TokenType.STRING) { info.name = externalName(arg.value); named = true; }
    else if (arg.type === TokenType.IDENTIFIER && p.constants.get(word)?.valueType === 'string') {
      info.name = externalName(String(p.constants.get(word)!.value));
      named = true;
    } else if (arg.type === TokenType.IDENTIFIER) {
      info.nameVar = word;   // free form : nom non quoté = variable (ou constante) qui contient le nom de la data area
      info.name = '';
      named = true;
    } else throw unsupported(`DTAARA(${arg.value.toUpperCase()}) : le nom doit être un littéral, une constante nommée ou une variable`, arg);
    if (p.check(TokenType.COLON)) p.advance();
  }
  p.expect(TokenType.RPAREN);
  if (info.nameVar && info.auto) throw unsupported(`DTAARA(variable) avec *AUTO sur ${varName.toUpperCase()} (la data area est lue à l'initialisation)`, token as any);
  if (isDs && !info.auto) info.usrctl = true;   // sans *AUTO, *USRCTL par défaut
  if (!isDs) info.usrctl = true;
  return info;
}
