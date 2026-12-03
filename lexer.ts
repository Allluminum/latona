import * as C from './constants.js';

export enum TokenType {
    IDENTIFIER = 'IDENTIFIER',
    KEYWORD = 'KEYWORD',
    NUMBER = 'NUMBER',
    STRING = 'STRING',
    OPERATOR = 'OPERATOR',
    PUNCTUATION = 'PUNCTUATION',
    EOF = 'EOF',
    ERROR = 'ERROR'
}

export interface Token {
    type: TokenType;
    value: string;
    line: number;
    col: number;
    message?: string;
}

export class Lexer {
    private pos = 0;
    private line = 1;
    private col = 1;

    constructor( private readonly source: string ) {
    }

    private get current(): string {
        return this.source[this.pos] ?? '\0';
    }

    private get next(): string {
        return this.source[this.pos + 1] ?? '\0';
    }

    private get isEOF(): boolean {
        return this.pos >= this.source.length;
    }

    private advance(): string {
        const ch = this.current;
        if ( ch === C.NEWLINE ) {
            this.line++;
            this.col = 1;
        } else {
            this.col++;
        }
        this.pos++;
        return ch;
    }

    private skipWhitespaceAndComments(): void { // двигаем pos до следующей значимой лексемы
        while ( !this.isEOF ) {
            const ch = this.current;
            if ( C.WHITESPACE.includes( ch ) ) {
                this.advance();
                continue;
            } // пробелы
            if ( ch === C.SLASH && this.next === C.SLASH ) { // однострочный комментарий
                this.advance();
                this.advance();
                while ( !this.isEOF && this.current !== C.NEWLINE ) this.advance();
                continue;
            }
            if ( ch === C.SLASH && this.next === C.STAR ) { // многострочный
                this.advance();
                this.advance();
                while ( !this.isEOF && !( this.current === (C.STAR as string) && this.next === (C.SLASH as string) ) ) this.advance();
                if ( !this.isEOF ) {
                    this.advance();
                    this.advance();
                }
                continue;
            }
            break;
        }
    }

    public nextToken(): Token {
        this.skipWhitespaceAndComments();
        if ( this.isEOF ) return { type: TokenType.EOF, value: '', line: this.line, col: this.col };

        const ch = this.current;

        if ( ch === C.DOUBLE_QUOTE || ch === C.SINGLE_QUOTE ) return this.readString( ch );
        if ( /\d/.test( ch ) || ( ch === C.DOT && /\d/.test( this.next ) ) ) return this.readNumber();
        if ( /[a-zA-Z_]/.test( ch ) ) return this.readIdentifier();

        const opToken = this.tryReadOperator();
        if ( opToken ) return opToken;

        if ( C.PUNCTUATION.includes( ch ) ) {
            this.advance();
            return { type: TokenType.PUNCTUATION, value: ch, line: this.line, col: this.col - 1 };
        }

        const unknown = this.advance();
        return {
            type: TokenType.ERROR,
            value: unknown,
            line: this.line,
            col: this.col - 1,
            message: `Неизвестный символ '${ unknown }'`
        };
    }

    private tryReadOperator(): Token | null {
        if ( C.MULTI_OPERATORS.some( op => op.startsWith( this.current ) ) ) {
            let op = this.current;
            const twoChar = this.current + this.next;
            if ( (C.MULTI_OPERATORS as readonly string[]).includes( twoChar ) ) {
                op = twoChar;
                this.advance();
            }
            this.advance();
            return { type: TokenType.OPERATOR, value: op, line: this.line, col: this.col - op.length };
        }
        if ( (C.SINGLE_OPERATORS as string).includes( this.current ) ) {
            const op = this.current;
            this.advance();
            return { type: TokenType.OPERATOR, value: op, line: this.line, col: this.col - 1 };
        }
        return null;
    }

    private readString( quote: string ): Token {
        const startLine = this.line;
        const startCol = this.col;
        let value = '';
        this.advance(); // открывающая кавычка
        while ( !this.isEOF && this.current !== C.NEWLINE ) {
            const ch = this.current;
            if ( ch === quote ) {
                this.advance();
                return { type: TokenType.STRING, value, line: startLine, col: startCol };
            }
            if ( ch === C.BACKSLASH ) {
                const escLine = this.line;
                const escCol = this.col;
                this.advance();
                const decoded = this.readEscape();
                if ( decoded.ok ) {
                    value += decoded.value;
                    continue;
                }
                return {
                    type: TokenType.ERROR,
                    value: decoded.raw,
                    line: escLine,
                    col: escCol,
                    message: `Неизвестная escape-последовательность '\\${ decoded.raw }'`
                };
            }
            value += this.advance();
        }
        // строка не может переноситься: перевод строки или конец файла до закрывающей кавычки
        return { type: TokenType.ERROR, value, line: startLine, col: startCol, message: 'Не закрытая строка' };
    }

    /** Читает escape-последовательность после обратного слэша: \n \t \r \0 \\ \" \' \uXXXX. */
    private readEscape(): { ok: true; value: string } | { ok: false; raw: string } {
        if ( this.isEOF || this.current === C.NEWLINE ) return { ok: false, raw: '' };
        const ch = this.advance();
        const simple = C.SIMPLE_ESCAPES[ch];
        if ( simple !== undefined ) return { ok: true, value: simple };
        if ( ch === 'u' ) {
            let hex = '';
            while ( hex.length < 4 && /[0-9a-fA-F]/.test( this.current ) ) hex += this.advance();
            if ( hex.length === 4 ) return { ok: true, value: String.fromCharCode( parseInt( hex, 16 ) ) };
            return { ok: false, raw: 'u' + hex };
        }
        return { ok: false, raw: ch };
    }

    private readNumber(): Token {
        const startCol = this.col;
        let value = '';
        let hasDot = false;
        while ( !this.isEOF ) {
            const ch = this.current;
            if ( /\d/.test( ch ) ) value += this.advance();
            else if ( ch === C.DOT ) {
                if ( !hasDot ) {
                    hasDot = true;
                    value += this.advance();
                } else {
                    return { // две точки в числе 1.1.2
                        type: TokenType.ERROR,
                        value,
                        line: this.line,
                        col: startCol,
                        message: 'Неправильное число'
                    };
                }
            } else break;
        }
        return { type: TokenType.NUMBER, value, line: this.line, col: startCol };
    }

    private readIdentifier(): Token {
        const startCol = this.col;
        let value = '';
        while ( !this.isEOF && /[a-zA-Z0-9_]/.test( this.current ) ) value += this.advance();
        const type = (C.KEYWORD_SET as Set<string>).has( value ) ? TokenType.KEYWORD : TokenType.IDENTIFIER;
        return { type, value, line: this.line, col: startCol };
    }

    public tokenize(): Token[] {
        const tokens: Token[] = [];
        let token: Token;
        do {
            token = this.nextToken();
            tokens.push( token );
            if ( token.type === TokenType.ERROR ) break; // парсер превратит ERROR-токен в исключение с позицией
        } while ( token.type !== TokenType.EOF );
        return tokens;
    }
}