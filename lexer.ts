import * as C from './constants.js';

export enum TokenType {
    IDENTIFIER = 'IDENTIFIER',
    KEYWORD = 'KEYWORD',
    NUMBER = 'NUMBER',
    STRING = 'STRING',
    TEMPLATE = 'TEMPLATE', // строка с подстановками ${...}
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
    /** Для TEMPLATE: чередование текста и исходников выражений из ${...}. */
    parts?: TemplatePart[];
}

/** Исходник выражения из ${...} и позиция его первого символа. */
export interface TemplateExpressionSource {
    source: string;
    line: number;
    col: number;
}

export type TemplatePart = string | TemplateExpressionSource;

export class Lexer {
    private pos = 0;
    private line: number;
    private col: number;

    /** start — позиция начала source в исходном файле (для выражений внутри ${...}). */
    constructor( private readonly source: string, start: { line: number; col: number } = { line: 1, col: 1 } ) {
        this.line = start.line;
        this.col = start.col;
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
        const parts: TemplatePart[] = [];
        this.advance(); // открывающая кавычка
        while ( !this.isEOF && this.current !== C.NEWLINE ) {
            const ch = this.current;
            if ( ch === quote ) {
                this.advance();
                if ( parts.length === 0 ) return { type: TokenType.STRING, value, line: startLine, col: startCol };
                parts.push( value );
                return { type: TokenType.TEMPLATE, value: '', parts, line: startLine, col: startCol };
            }
            if ( ch === '$' && this.next === C.OPEN_BRACE ) {
                const exprLine = this.line;
                const exprCol = this.col;
                this.advance();
                this.advance();
                const result = this.readInterpolation();
                if ( typeof result !== 'string' ) {
                    return { type: TokenType.ERROR, value, line: result.line, col: result.col, message: result.message };
                }
                parts.push( value, { source: result, line: exprLine, col: exprCol + 2 } );
                value = '';
                continue;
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

    /**
     * Читает исходник выражения внутри ${...} до парной '}' (сама '}' съедается).
     * Учитывает вложенные скобки и строки, в том числе с той же кавычкой и своими подстановками
     * (как шаблонные строки JS): "${ x > 1 ? "a" : "b" }", "${ "внутри ${y}" }".
     */
    private readInterpolation(): string | { message: string; line: number; col: number } {
        const startLine = this.line;
        const startCol = this.col - 2;
        const unclosed = { message: "Не закрыта подстановка '${': нет '}' до конца строки", line: startLine, col: startCol };
        let depth = 0;
        let source = '';
        while ( !this.isEOF && this.current !== C.NEWLINE ) {
            const ch = this.current;
            if ( ch === C.DOUBLE_QUOTE || ch === C.SINGLE_QUOTE ) {
                const nested = this.copyNestedString();
                if ( nested === null ) return unclosed;
                source += nested;
                continue;
            }
            if ( ch === C.OPEN_BRACE ) depth++;
            if ( ch === C.CLOSE_BRACE ) {
                if ( depth === 0 ) {
                    this.advance();
                    return source;
                }
                depth--;
            }
            source += this.advance();
        }
        return unclosed;
    }

    /** Копирует строку внутри подстановки как есть (её разберёт лексер подстановки). null — строка не закрыта. */
    private copyNestedString(): string | null {
        const quote = this.current;
        let out = this.advance();
        while ( !this.isEOF && this.current !== C.NEWLINE ) {
            const ch = this.current;
            if ( ch === C.BACKSLASH ) {
                out += this.advance();
                if ( !this.isEOF && this.current !== C.NEWLINE ) out += this.advance();
            } else if ( ch === quote ) {
                return out + this.advance();
            } else if ( ch === '$' && this.next === C.OPEN_BRACE ) {
                out += this.advance() + this.advance();
                const inner = this.readInterpolation();
                if ( typeof inner !== 'string' ) return null;
                out += inner + C.CLOSE_BRACE;
            } else {
                out += this.advance();
            }
        }
        return null;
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