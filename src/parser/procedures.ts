import { parseOnExit } from './on-exit';
import { TokenType, ASTNode, DataTypeNode, ParameterNode, FileDeclarationNode } from '../types';
import { parseFileDeclaration, parseLikefileModel } from './files';
import { ParserState, newSubScope } from './state';
import { unsupported } from './constants';
import { parseVariableDeclaration, parseConstantDeclaration, rememberDateTime } from './declarations/variables';
import { parseDataType } from './declarations/keywords';
import { parseDataStructure } from './declarations/data-structure';
import { isDsLikeParameter, parseDsLikeParameter, rememberDsLike } from './declarations/ds-like';
import { parseStatement } from './statements/statement';
import { isOpcode, parseSubroutine, checkAfterSubroutines, finishSubScope } from './subroutines';

export function parseProcedure(p: ParserState): ASTNode {
  p.expect(TokenType.DCL_PROC);
  const name = p.expectName().value;
  p.skipToSemicolon(); // Mots-clés : export, etc.

  let returnType: DataTypeNode | undefined;
  let parameters: ParameterNode[] = [];
  const body: ASTNode[] = [];
  const files: FileDeclarationNode[] = [];
  const outerFiles = { names: new Set(p.fileNames), usage: new Map(p.fileUsage), infds: new Map(p.infdsNames), workstn: new Set(p.infdsWorkstn) };
  const outerNames = new Set(p.dateTimeNames);
  const outerReadOnly = new Map(p.readOnlyNames);
  const outerArrays = new Map(p.arrayNames);
  const outerConstants = new Map(p.constants);
  const outerDs = new Map(p.dsInfo);
  const outerSubScope = p.subScope;
  p.subScope = newSubScope(true);
  p.inProcedure = true;

  let onExit: { indicator?: string; body: ASTNode[] } | undefined;
  while (!p.check(TokenType.END_PROC) && !p.isAtEnd()) {
    if (isOpcode(p, 'on-exit')) {
      onExit = parseOnExit(p);
      continue;
    }
    if (isOpcode(p, 'begsr')) {
      body.push(parseSubroutine(p));
      continue;
    }
    checkAfterSubroutines(p, []);
    if (p.check(TokenType.DCL_PI)) {
      ({ returnType, parameters } = parseProcedureInterface(p));
    } else if (p.check(TokenType.DCL_S)) {
      body.push(parseVariableDeclaration(p));
    } else if (p.check(TokenType.DCL_C)) {
      body.push(parseConstantDeclaration(p));
    } else if (p.check(TokenType.DCL_DS)) {
      body.push(parseDataStructure(p));
    } else if (p.check(TokenType.DCL_PR)) {
      body.push(parsePrototype(p));
    } else if (p.check(TokenType.DCL_F)) {
      files.push(parseFileDeclaration(p, true));
    } else {
      body.push(parseStatement(p));
    }
  }

  finishSubScope(p);
  p.subScope = outerSubScope;
  p.inProcedure = false;
  p.fileNames = outerFiles.names; // Les fichiers locaux disparaissent avec la procédure
  p.fileUsage = outerFiles.usage;
  p.infdsNames = outerFiles.infds;
  p.infdsWorkstn = outerFiles.workstn;
  p.localInfds.clear();
  p.expect(TokenType.END_PROC);
  p.dateTimeNames = outerNames; // Les noms locaux disparaissent avec la procédure
  p.readOnlyNames = outerReadOnly;
  p.arrayNames = outerArrays;
  p.constants = outerConstants;
  p.dsInfo = outerDs;
  p.skipToSemicolon(); // end-proc peut répéter le nom

  return { type: 'Procedure', name, returnType, parameters, body, ...(files.length > 0 ? { files } : {}), ...(onExit ? { onExit } : {}) };
}

// dcl-pi nom|*n [type-retour] [mots-clés]; paramètres... end-pi;
// Type de la valeur de retour : LIKEDS(modèle) renvoie une structure de données (sans DIM) ; LIKEREC et LIKE restent refusés
function parseReturnType(p: ParserState): DataTypeNode {
  if (!isDsLikeParameter(p) || p.peek().value.toLowerCase() !== 'likeds') return parseDataType(p);
  const dataType = parseDsLikeParameter(p);
  const next = p.peek();
  if (next.type === TokenType.IDENTIFIER && /^dim$/i.test(next.value)) throw unsupported('DIM sur la valeur de retour LIKEDS (tableau de structures de données renvoyé)', next);
  return dataType;
}

export function parseProcedureInterface(p: ParserState): { returnType?: DataTypeNode; parameters: ParameterNode[] } {
  p.expect(TokenType.DCL_PI);
  if (!p.isName() && !p.check(TokenType.SPECIAL_VALUE)) {
    throw new Error(`Nom ou *N attendu après DCL-PI à la ligne ${p.peek().line}`);
  }
  p.advance();

  const next = p.peek();
  const isLikeKeyword = next.type === TokenType.IDENTIFIER && /^like(ds|rec)?$/i.test(next.value);
  const returnType = p.isTypeToken() || isLikeKeyword ? parseReturnType(p) : undefined;
  // Autres mots-clés de l'interface (EXTPGM, EXTPROC...) : sans effet ici
  while (!p.check(TokenType.SEMICOLON) && !p.check(TokenType.END_PI) && !p.isAtEnd()) {
    if (p.advance().type === TokenType.IDENTIFIER && p.check(TokenType.LPAREN)) p.skipParenthesized();
  }

  const parameters: ParameterNode[] = [];
  if (p.check(TokenType.END_PI)) {
    // Forme courte : dcl-pi *n end-pi;
    p.advance();
    p.expect(TokenType.SEMICOLON);
    return { returnType, parameters };
  }
  p.expect(TokenType.SEMICOLON);

  while (!p.check(TokenType.END_PI) && !p.isAtEnd()) {
    parameters.push(parseParameter(p, parameters.length + 1, false));
  }
  p.expect(TokenType.END_PI);
  p.skipToSemicolon();

  parameters.forEach(param => {
    if (param.likefile) {
      // Le paramètre est un fichier dans la procédure (qualifié, usage du modèle)
      p.fileNames.add(param.name.toUpperCase());
      p.fileUsage.set(param.name.toUpperCase(), p.fileTemplates.get(param.likefile)!.usage);
    }
    rememberDateTime(p, param.name, param.dataType);
    if (param.dataType.like) rememberDsLike(p, param.name, param.dataType.like);
    if (param.isConst) p.readOnlyNames.set(param.name.toLowerCase(), 'un paramètre CONST');
  });
  return { returnType, parameters };
}

// *N (paramètre sans nom) n'existe que dans un prototype : nom interne *N(position)
export function parseParameter(p: ParserState, position: number, allowUnnamed: boolean): ParameterNode {
  const unnamed = allowUnnamed && p.check(TokenType.SPECIAL_VALUE) && p.peek().value.toLowerCase() === '*n';
  if (unnamed) p.advance();
  const name = unnamed ? `*N(${position})` : p.expectName().value;
  const likefile = p.peek().value.toLowerCase() === 'likefile' && p.peekNext()?.type === TokenType.LPAREN;
  if (likefile) p.advance();
  const model = likefile ? parseLikefileModel(p) : undefined;
  const dataType: DataTypeNode = model ? { type: 'DataType', typeName: 'file' }
    : isDsLikeParameter(p) ? parseDsLikeParameter(p) : parseDataType(p);
  let isConst = false;
  let byValue = false;
  const options: string[] = [];

  while (!p.check(TokenType.SEMICOLON) && !p.isAtEnd()) {
    const token = p.advance();
    const keyword = token.value.toLowerCase();
    if (model && ['const', 'value'].includes(keyword)) {
      throw unsupported(`${keyword.toUpperCase()} avec un paramètre LIKEFILE(${model.name.toUpperCase()}) (un fichier se passe toujours par référence)`, token);
    }
    if (keyword === 'const') {
      isConst = true;
    } else if (keyword === 'value') {
      byValue = true;
    } else if (keyword === 'options' && p.check(TokenType.LPAREN)) {
      p.advance();
      while (!p.check(TokenType.RPAREN) && !p.isAtEnd()) {
        const option = p.advance();
        if (option.type === TokenType.COLON) continue;
        if (model && option.value.toLowerCase() === '*omit') {
          throw unsupported(`OPTIONS(*OMIT) avec un paramètre LIKEFILE(${model.name.toUpperCase()}) (interdit : un fichier ne s'omet pas)`, option);
        }
        if (option.value.toLowerCase() !== '*nopass') {
          throw unsupported(`OPTIONS(${option.value.toUpperCase()})`, option);
        }
        options.push('*nopass');
      }
      p.expect(TokenType.RPAREN);
    } else {
      throw unsupported(`Le mot-clé ${token.value.toUpperCase()} de paramètre`, token);
    }
  }
  p.expect(TokenType.SEMICOLON);

  const param: ParameterNode = { type: 'Parameter', name, dataType, isConst, byValue, options };
  if (model) param.likefile = model.name.toUpperCase();
  return param;
}

// dcl-pr nom [type-retour] [EXTPGM['nom'] | EXTPROC['nom']] ; paramètres... end-pr;
// Sans EXTPGM ni EXTPROC, le prototype désigne une procédure du même nom.
export function parsePrototype(p: ParserState): ASTNode {
  p.expect(TokenType.DCL_PR);
  const name = p.expectName().value;

  const next = p.peek();
  const isLikeKeyword = next.type === TokenType.IDENTIFIER && /^like(ds|rec)?$/i.test(next.value);
  const returnType = p.isTypeToken() || isLikeKeyword ? parseReturnType(p) : undefined;

  let kind: 'program' | 'procedure' = 'procedure';
  let externalName = name;
  let explicitName = false;
  let externalPointer: string | undefined;
  while (!p.check(TokenType.SEMICOLON) && !p.check(TokenType.END_PR) && !p.isAtEnd()) {
    const token = p.advance();
    const keyword = token.value.toLowerCase();
    if (keyword === 'extpgm' || keyword === 'extproc') {
      kind = keyword === 'extpgm' ? 'program' : 'procedure';
      if (p.check(TokenType.LPAREN)) {
        p.advance();
        const target = p.advance();
        if (target.type === TokenType.STRING) {
          externalName = target.value;
          explicitName = true;
        } else if (keyword === 'extproc' && target.type === TokenType.IDENTIFIER && !p.check(TokenType.COLON)) {
          externalPointer = target.value;
        } else {
          throw unsupported(`${keyword.toUpperCase()} avec un nom non littéral ou un pointeur de procédure`, target);
        }
        p.expect(TokenType.RPAREN);
      }
    } else if (p.check(TokenType.LPAREN)) {
      p.skipParenthesized(); // OPDESC, RTNPARM... : sans effet ici
    }
  }

  const parameters: ParameterNode[] = [];
  if (p.check(TokenType.END_PR)) {
    // Forme courte : dcl-pr nom extpgm end-pr;
    p.advance();
    p.expect(TokenType.SEMICOLON);
  } else {
    p.expect(TokenType.SEMICOLON);
    while (!p.check(TokenType.END_PR) && !p.isAtEnd()) {
      parameters.push(parseParameter(p, parameters.length + 1, true));
    }
    p.expect(TokenType.END_PR);
    p.skipToSemicolon();
  }

  return { type: 'Prototype', name, kind, externalName, ...(explicitName ? { explicitName } : {}), ...(externalPointer ? { externalPointer } : {}), returnType, parameters };
}
