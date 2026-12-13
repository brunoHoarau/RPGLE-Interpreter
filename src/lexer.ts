import { Token, TokenType } from './types';
import { CopyOptions, compileDirective } from './copybooks';
import { splitCtdata, CtdataSections } from './ctdata';
import { KEYWORDS } from './lexer-keywords';
export type LexerOptions = CopyOptions;

const DATE_FORMAT_NAMES = /^\*(iso|usa|eur|jis|hms|mdy|dmy|ymd|jul|dmyy|mdyy|yymd|longjul|cymd|cmdy|cdmy)$/i;

export class Lexer {
  private code: string;
  private pos: number = 0;
  private line: number = 1;
  private column: number = 1;
  private tokens: Token[] = [];
  private options: LexerOptions;
  private ctdata: CtdataSections;
  constructor(code: string, options: LexerOptions = {}) {
    ({ code: this.code, sections: this.ctdata } = splitCtdata(code));
    this.options = options;
  }

  tokenize(): Token[] {
    while (this.pos < this.code.length) {
      this.skipWhitespaceAndComments();
      if (this.pos >= this.code.length) break;

      const char = this.code[this.pos];

      if (this.match('**free')) {
        this.advance(6);
        continue;
      }

      if (char === '/' && this.isAlpha(this.peek(1)) && this.atLineStart()) {
        this.readDirective();
        continue;
      }

      if (char === ';') {
        this.addToken(TokenType.SEMICOLON, ';');
        this.advance();
      } else if (char === '(') {
        this.addToken(TokenType.LPAREN, '(');
        this.advance();
      } else if (char === ')') {
        this.addToken(TokenType.RPAREN, ')');
        this.advance();
      } else if (char === ':') {
        this.addToken(TokenType.COLON, ':');
        this.advance();
      } else if (char === ',') {
        this.addToken(TokenType.COMMA, ',');
        this.advance();
      } else if (char === '+' && this.peek(1) === '=') {
        this.addToken(TokenType.PLUS_EQUALS, '+=');
        this.advance(2);
      } else if (char === '+') {
        this.addToken(TokenType.PLUS, '+');
        this.advance();
      } else if (char === '-' && this.peek(1) === '=') {
        this.addToken(TokenType.MINUS_EQUALS, '-=');
        this.advance(2);
      } else if (char === '-') {
        this.addToken(TokenType.MINUS, '-');
        this.advance();
      } else if (char === '*') {
    if (this.peek(1) === '*' && this.peek(2) === '=') {
        this.addToken(TokenType.POWER_EQUALS, '**=');
        this.advance(3);
    } else if (this.peek(1) === '=') {
        this.addToken(TokenType.MULTIPLY_EQUALS, '*=');
        this.advance(2);
    } else if (this.peek(1) === '*') {
        // Puissance : **
        this.addToken(TokenType.POWER, '**');
        this.advance(2);
    } else if (this.isAlpha(this.peek(1))) {
        // Valeur spéciale : *blank, *on, *off, *zero, *all, *hival, *loval, *ext, *joblog, etc.
        this.readSpecialValue();
      } else {
          // Multiplication : *
          this.addToken(TokenType.MULTIPLY, '*');
          this.advance();
      }
    } else if (char === '/' && this.peek(1) === '=') {
        this.addToken(TokenType.DIVIDE_EQUALS, '/=');
        this.advance(2);
    } else if (char === '/') {
        this.addToken(TokenType.DIVIDE, '/');
        this.advance();
      } else if (char === '=') {
        this.addToken(TokenType.EQUALS, '=');
        this.advance();
      } else if (char === '<') {
        if (this.peek(1) === '>') {
          this.addToken(TokenType.NOT_EQUALS, '<>');
          this.advance(2);
        } else if (this.peek(1) === '=') {
          this.addToken(TokenType.LESS_EQ, '<=');
          this.advance(2);
        } else {
          this.addToken(TokenType.LESS, '<');
          this.advance();
        }
      } else if (char === '>') {
        const orEqual = this.peek(1) === '=';
        this.addToken(orEqual ? TokenType.GREATER_EQ : TokenType.GREATER, orEqual ? '>=' : '>');
        this.advance(orEqual ? 2 : 1);
      } else if (char === '|' && this.peek(1) === '|') {
        this.addToken(TokenType.SQL_CONCAT, '||');
        this.advance(2);
      } else if (char === "'" || char === '"') {
        this.readString(char);
      } else if (char === '.') {
    // Vérifier si c'est un nombre décimal (ex: .5) ou un point séparateur (ex: table.colonne)
    if (this.isDigit(this.peek(1))) {
        this.readNumber();
    } else {
        this.addToken(TokenType.DOT, '.');
        this.advance();
    }
    } else if (this.isDigit(char)) {
        this.readNumber();
      } else if (char === '%') {
        this.readBuiltin();
      } else if (char === '*') {
        this.readSpecialValue();
      } else if (/x/i.test(char) && this.peek(1) === "'") {
        this.readHexLiteral();
      } else if (/[dtz]/i.test(char) && this.peek(1) === "'") {
        // Littéraux D'2026-10-04', T'13.45.00', Z'2026-10-04-13.45.00.000000'
        this.readDateTimeLiteral(char.toLowerCase() as 'd' | 't' | 'z');
      } else if (this.isAlpha(char)) {
        this.readKeywordOrIdentifier();
      } else {
        throw new Error(`Caractère inattendu '${char}' à la ligne ${this.line}`);
      }
    }

    this.addToken(TokenType.EOF, '');
    if (this.ctdata.size > 0) this.tokens[this.tokens.length - 1].ctdata = this.ctdata;
    return this.tokens;
  }

  private skipWhitespaceAndComments() {
    while (this.pos < this.code.length) {
      const char = this.code[this.pos];

      if (char === ' ' || char === '\t' || char === '\r') {
        this.advance();
      } else if (char === '\n') {
        this.advance();
        this.line++;
        this.column = 1;
      } else if (char === '/' && this.peek(1) === '/') {
        // Commentaire ligne
        while (this.pos < this.code.length && this.code[this.pos] !== '\n') {
          this.advance();
        }
      } else if (char === '/' && this.peek(1) === '*') {
        // Commentaire bloc
        this.advance(2);
        while (this.pos < this.code.length && !(this.code[this.pos] === '*' && this.peek(1) === '/')) {
          if (this.code[this.pos] === '\n') {
            this.line++;
            this.column = 1;
          }
          this.advance();
        }
        this.advance(2);
      } else {
        break;
      }
    }
  }

  private readString(quote: string) {
    this.advance(); // Skip opening quote
    let value = '';

    while (this.pos < this.code.length) {
      if (this.code[this.pos] === quote) {
        if (this.peek(1) !== quote) break;
        value += quote; // Quote doublée = quote littérale
        this.advance(2);
      } else {
        value += this.code[this.pos];
        this.advance();
      }
    }

    this.advance(); // Skip closing quote
    this.addToken(TokenType.STRING, value);
  }

  // X'C1F2' : chaque paire de chiffres hexadécimaux est un octet (un caractère de code 0..255) ; nombre pair de chiffres exigé
  private readHexLiteral() {
    const line = this.line;
    this.advance(); // X ; readString lit le texte entre apostrophes
    this.readString("'");
    const token = this.tokens[this.tokens.length - 1];
    if (token.value.length === 0 || token.value.length % 2 !== 0 || !/^[0-9A-Fa-f]+$/.test(token.value)) {
      throw new Error(`Littéral hexadécimal X'${token.value}' invalide à la ligne ${line} : un nombre pair (non nul) de chiffres hexadécimaux 0-9, A-F est attendu`);
    }
    token.value = token.value.replace(/../g, pair => String.fromCharCode(parseInt(pair, 16)));
    token.hex = true;
  }

  private readDateTimeLiteral(letter: 'd' | 't' | 'z') {
    const types = { d: TokenType.DATE_LITERAL, t: TokenType.TIME_LITERAL, z: TokenType.TIMESTAMP_LITERAL };
    this.advance(); // La lettre ; readString lit le texte entre apostrophes
    this.readString("'");
    this.tokens[this.tokens.length - 1].type = types[letter];
  }

  private readNumber() {
    let value = '';

    while (this.pos < this.code.length && (this.isDigit(this.code[this.pos]) || this.code[this.pos] === '.')) {
      value += this.code[this.pos];
      this.advance();
    }

    // Exposant d'un littéral flottant : E ou e, signe facultatif, chiffres (1.5E3, 1.2e-3, 5E+2)
    const exponent = /^[eE][+-]?[0-9]+/.exec(this.code.slice(this.pos, this.pos + 12));
    if (exponent) {
      value += exponent[0];
      this.advance(exponent[0].length);
    }

    this.addToken(TokenType.NUMBER, value);
  }

  private readBuiltin() {
    this.advance(); // Skip %
    let name = '%';

    while (this.pos < this.code.length && this.isAlphaNumeric(this.code[this.pos])) {
      name += this.code[this.pos];
      this.advance();
    }

    this.addToken(TokenType.BUILTIN, name);
  }

  private readSpecialValue() {
    let value = '*';
    this.advance(); // Skip *

    while (this.pos < this.code.length && this.isAlphaNumeric(this.code[this.pos])) {
      value += this.code[this.pos];
      this.advance();
    }

    // Format de date ou d'heure suivi de son séparateur, juste avant la parenthèse : *DMY- , *HMS& , *YMD,
    const separator = this.code[this.pos];
    if (DATE_FORMAT_NAMES.test(value) && separator !== undefined && '/-.,&:'.includes(separator) && this.code[this.pos + 1] === ')') {
      value += separator;
      this.advance();
    }

    this.addToken(TokenType.SPECIAL_VALUE, value.toLowerCase());
  }

    private readKeywordOrIdentifier() {
    let value = '';

    while (this.pos < this.code.length && this.isAlphaNumeric(this.code[this.pos])) {
      value += this.code[this.pos];
      this.advance();
    }

    // Le tiret n'appartient au mot que pour les mots-clés composés (dcl-s, on-error...) ;
    // sinon c'est une soustraction : a-b
    const suffix = this.code.slice(this.pos).match(/^-[A-Za-z]+/);
    if (suffix && Lexer.HYPHENATED_KEYWORDS.has((value + suffix[0]).toLowerCase())) {
      value += suffix[0];
      this.advance(suffix[0].length);
    }

    const lowerValue = value.toLowerCase();
    const keyword = this.getKeywordType(lowerValue);

    if (keyword) {
      this.addToken(keyword, lowerValue);
    } else {
      this.addToken(TokenType.IDENTIFIER, value);
    }
  }

  private static readonly HYPHENATED_KEYWORDS = new Set([
    'ctl-opt', 'dcl-s', 'dcl-c', 'dcl-ds', 'dcl-f', 'dcl-proc', 'dcl-pi', 'dcl-pr',
    'dcl-subf', 'dcl-parm', 'end-ds', 'end-pi', 'end-pr', 'end-proc', 'for-each', 'on-error', 'on-exit',
    // Codes opération composés (non supportés, mais reconnus comme un seul mot)
    'eval-corr', 'xml-into', 'xml-sax', 'data-into', 'data-gen', 'snd-msg', 'on-excp',
  ]);

  private getKeywordType(keyword: string): TokenType | null {
    return KEYWORDS[keyword] || null;
  }

  // Le caractère courant est le premier non blanc de sa ligne
  private atLineStart(): boolean {
    for (let i = this.pos - 1; i >= 0 && this.code[i] !== '\n'; i--) {
      if (!' \t\r'.includes(this.code[i])) return false;
    }
    return true;
  }

  // Directive de compilation (/COPY, /INCLUDE, /EOF…) : le reste de la ligne est consommé
  private readDirective() {
    let end = this.code.indexOf('\n', this.pos);
    if (end < 0) end = this.code.length;
    const result = compileDirective(this.code.slice(this.pos + 1, end), this.line, this.options,
      (source, options) => new Lexer(source, options).tokenize());
    this.advance(end - this.pos);
    if (result === 'eof') this.pos = this.code.length;
    else this.tokens.push(...result.filter(t => t.type !== TokenType.EOF));
  }

  private addToken(type: TokenType, value: string) {
    this.tokens.push({
      type,
      value,
      line: this.line,
      column: this.column
    });
  }

  private advance(count: number = 1) {
    for (let i = 0; i < count; i++) {
      this.pos++;
      this.column++;
    }
  }

  private peek(offset: number = 1): string {
    return this.code[this.pos + offset] || '';
  }

  private match(text: string): boolean {
    return this.code.substr(this.pos, text.length).toLowerCase() === text.toLowerCase();
  }

  private isDigit(char: string): boolean {
    return char >= '0' && char <= '9';
  }

  private isAlpha(char: string): boolean {
    return (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || char === '_';
  }

  private isAlphaNumeric(char: string): boolean {
    return this.isAlpha(char) || this.isDigit(char);
  }
}