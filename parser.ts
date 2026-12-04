// parser.ts — рекурсивный спуск: токены → AST (см. ast.ts).
import { Lexer, TokenType, type Token } from './lexer.js';
import { CompileError, type SourceLoc } from './diagnostics.js';
import {
    NodeType, type ASTNode, type ProgramNode, type BlockNode, type DeclarationNode,
    type FunctionDeclNode, type IfStatementNode, type WhileStatementNode, type ForStatementNode,
    type ReturnStatementNode, type CreateExpressionNode, type ForOfStatementNode, type TryStatementNode, type Property, type LiteralValue
} from './ast.js';
import * as C from './constants.js';

// Типы AST исторически импортировались из parser.js — оставляем реэкспорт.
export * from './ast.js';

/** Уровни бинарных операторов, от низшего приоритета к высшему. Все левоассоциативные. */
const BINARY_LEVELS: readonly (readonly string[])[] = [
    ['||'],
    ['&&'],
    ['==', '!='],
    ['<', '>', '<=', '>='],
    ['+', '-'],
    ['*', '/', '%'],
];

export interface ParserOptions {
    /** Печатать токены в консоль (отладочный лог). По умолчанию включено. */
    debugTokens?: boolean;
}

export class Parser {
    private tokens: Token[] = [];
    private pos = 0;
    private currentToken: Token;

    constructor(source: string, options: ParserOptions = {}) {
        const lexer = new Lexer(source);
        this.tokens = lexer.tokenize();
        if (options.debugTokens ?? true) console.log(this.tokens);
        const lexError = this.tokens.find(t => t.type === TokenType.ERROR);
        if (lexError) throw CompileError.at(lexError.message ?? 'Ошибка лексера', locOf(lexError));
        this.currentToken = this.tokens[0];
    }

    // ---------- работа с токенами ----------

    private advance(): Token {
        const token = this.currentToken;
        if (this.pos < this.tokens.length - 1) this.pos++; // EOF — последний токен, дальше не уходим
        this.currentToken = this.tokens[this.pos];
        return token;
    }

    private peek(offset = 1): Token {
        return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
    }

    private check(type: TokenType, value?: string): boolean {
        return this.currentToken.type === type && (value === undefined || this.currentToken.value === value);
    }

    private checkPunct(value: string): boolean {
        return this.check(TokenType.PUNCTUATION, value);
    }

    private match(type: TokenType, value?: string): Token | null {
        return this.check(type, value) ? this.advance() : null;
    }

    private expect(type: TokenType, value?: string): Token {
        const token = this.match(type, value);
        if (!token) {
            const what = value !== undefined ? `'${value}'` : describeType(type);
            throw this.error(`Ожидалось ${what}, а встретилось ${describeToken(this.currentToken)}`);
        }
        return token;
    }

    private error(message: string, token: Token = this.currentToken): CompileError {
        return CompileError.at(message, locOf(token));
    }

    /** `;` между инструкциями необязательна: перевод строки тоже разделяет инструкции. */
    private optionalSemicolon(): void {
        this.match(TokenType.PUNCTUATION, C.SEMICOLON);
    }

    // ---------- инструкции ----------

    public parse(): ProgramNode {
        const body: ASTNode[] = [];
        while (!this.check(TokenType.EOF)) body.push(this.parseStatement());
        return { type: NodeType.PROGRAM, body, loc: { line: 1, col: 1 } };
    }

    private parseStatement(): ASTNode {
        if (this.currentToken.type === TokenType.KEYWORD) {
            switch (this.currentToken.value) {
                case C.KEYWORDS.VARIA:
                case C.KEYWORDS.CONSTANS:
                    return this.parseDeclaration();
                case C.KEYWORDS.FUNCTIO:
                    return this.parseFunctionDeclaration();
                case C.KEYWORDS.SI:
                    return this.parseIfStatement();
                case C.KEYWORDS.DUM:
                    return this.parseWhileStatement();
                case C.KEYWORDS.PRO:
                    return this.parseForStatement();
                case C.KEYWORDS.REDDO:
                    return this.parseReturnStatement();
                case C.KEYWORDS.FRANGE:
                case C.KEYWORDS.PERGE: {
                    const token = this.advance();
                    this.optionalSemicolon();
                    const type = token.value === C.KEYWORDS.FRANGE ? NodeType.BREAK_STATEMENT : NodeType.CONTINUE_STATEMENT;
                    return { type, loc: locOf(token) };
                }
                case C.KEYWORDS.CONARE:
                    return this.parseTryStatement();
                case C.KEYWORDS.IACE: {
                    const loc = locOf(this.advance());
                    const argument = this.parseExpression();
                    this.optionalSemicolon();
                    return { type: NodeType.THROW_STATEMENT, argument, loc };
                }
                case C.KEYWORDS.CAPE:
                case C.KEYWORDS.DENIQUE:
                    throw this.error(`'${this.currentToken.value}' без conare: ожидается conare { ... } ${this.currentToken.value} ...`);
                case C.KEYWORDS.ALIAS:
                    throw this.error("'alias' без si: ветка alias должна идти сразу после блока si (...) { ... }");
            }
        }
        if (this.checkPunct(C.OPEN_BRACE)) return this.parseBlock();

        const loc = locOf(this.currentToken);
        const expression = this.parseExpression();
        this.optionalSemicolon();
        return { type: NodeType.EXPRESSION_STATEMENT, expression, loc };
    }

    /** inForHeader: в `pro (varia i = 0; ...)` точка с запятой после объявления обязательна. */
    private parseDeclaration(inForHeader = false): DeclarationNode {
        const kindToken = this.advance();
        const nameToken = this.expect(TokenType.IDENTIFIER);
        if (!this.match(TokenType.OPERATOR, C.ASSIGN)) {
            throw this.error(`Объявление '${nameToken.value}' должно иметь инициализатор: ${kindToken.value} ${nameToken.value} = ...`);
        }
        const initializer = this.parseExpression();
        if (inForHeader) this.expect(TokenType.PUNCTUATION, C.SEMICOLON);
        else this.optionalSemicolon();
        return { type: NodeType.DECLARATION, kind: kindToken.value, name: nameToken.value, initializer, loc: locOf(nameToken) };
    }

    private parseFunctionDeclaration(): FunctionDeclNode {
        this.expect(TokenType.KEYWORD, C.KEYWORDS.FUNCTIO);
        const nameToken = this.expect(TokenType.IDENTIFIER);
        this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);
        const params: string[] = [];
        if (!this.checkPunct(C.CLOSE_PAREN)) {
            do {
                params.push(this.expect(TokenType.IDENTIFIER).value);
            } while (this.match(TokenType.PUNCTUATION, C.COMMA));
        }
        this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
        const body = this.parseBlock();
        return { type: NodeType.FUNCTION_DECL, name: nameToken.value, params, body, loc: locOf(nameToken) };
    }

    private parseParenCondition(): ASTNode {
        this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);
        const condition = this.parseExpression();
        this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
        return condition;
    }

    private parseIfStatement(): IfStatementNode {
        const loc = locOf(this.expect(TokenType.KEYWORD, C.KEYWORDS.SI));
        const condition = this.parseParenCondition();
        const thenBranch = this.parseBlock();
        let elseBranch: BlockNode | IfStatementNode | null = null;
        if (this.match(TokenType.KEYWORD, C.KEYWORDS.ALIAS)) {
            // alias si (...) { } — цепочка условий
            elseBranch = this.check(TokenType.KEYWORD, C.KEYWORDS.SI) ? this.parseIfStatement() : this.parseBlock();
        }
        return { type: NodeType.IF_STATEMENT, condition, thenBranch, elseBranch, loc };
    }

    private parseWhileStatement(): WhileStatementNode {
        const loc = locOf(this.expect(TokenType.KEYWORD, C.KEYWORDS.DUM));
        const condition = this.parseParenCondition();
        const body = this.parseBlock();
        return { type: NodeType.WHILE_STATEMENT, condition, body, loc };
    }

    /**
     * pro (init; condition; increment) { ... } — любая из трёх частей может быть пустой.
     * pro (x ex lista) { ... } — перебор элементов.
     */
    private parseForStatement(): ForStatementNode | ForOfStatementNode {
        const loc = locOf(this.expect(TokenType.KEYWORD, C.KEYWORDS.PRO));
        this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);

        if (this.check(TokenType.IDENTIFIER) && this.peek().type === TokenType.KEYWORD && this.peek().value === C.KEYWORDS.EX) {
            const variable = this.advance().value;
            this.advance(); // ex
            const iterable = this.parseExpression();
            this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
            const body = this.parseBlock();
            return { type: NodeType.FOR_OF_STATEMENT, variable, iterable, body, loc };
        }

        let init: ASTNode | null = null;
        if (this.check(TokenType.KEYWORD, C.KEYWORDS.VARIA) || this.check(TokenType.KEYWORD, C.KEYWORDS.CONSTANS)) {
            init = this.parseDeclaration(true);
        } else {
            if (!this.checkPunct(C.SEMICOLON)) init = this.parseExpression();
            this.expect(TokenType.PUNCTUATION, C.SEMICOLON);
        }

        const condition = this.checkPunct(C.SEMICOLON) ? null : this.parseExpression();
        this.expect(TokenType.PUNCTUATION, C.SEMICOLON);
        const increment = this.checkPunct(C.CLOSE_PAREN) ? null : this.parseExpression();
        this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);

        const body = this.parseBlock();
        return { type: NodeType.FOR_STATEMENT, init, condition, increment, body, loc };
    }

    /** conare { } [cape [(e)] { }] [denique { }] */
    private parseTryStatement(): TryStatementNode {
        const loc = locOf(this.expect(TokenType.KEYWORD, C.KEYWORDS.CONARE));
        const block = this.parseBlock();
        let handler: TryStatementNode['handler'] = null;
        if (this.match(TokenType.KEYWORD, C.KEYWORDS.CAPE)) {
            let param: string | null = null;
            if (this.match(TokenType.PUNCTUATION, C.OPEN_PAREN)) {
                param = this.expect(TokenType.IDENTIFIER).value;
                this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
            }
            handler = { param, body: this.parseBlock() };
        }
        const finalizer = this.match(TokenType.KEYWORD, C.KEYWORDS.DENIQUE) ? this.parseBlock() : null;
        if (!handler && !finalizer) throw this.error('После conare { ... } нужен cape или denique');
        return { type: NodeType.TRY_STATEMENT, block, handler, finalizer, loc };
    }

    private parseReturnStatement(): ReturnStatementNode {
        const loc = locOf(this.expect(TokenType.KEYWORD, C.KEYWORDS.REDDO));
        const argument = this.parseExpression();
        this.optionalSemicolon();
        return { type: NodeType.RETURN_STATEMENT, argument, loc };
    }

    private parseBlock(): BlockNode {
        const open = this.expect(TokenType.PUNCTUATION, C.OPEN_BRACE);
        const body: ASTNode[] = [];
        while (!this.checkPunct(C.CLOSE_BRACE)) {
            if (this.check(TokenType.EOF)) throw this.error(`Блок не закрыт: нет '}' для '{' в строке ${open.line}`, open);
            body.push(this.parseStatement());
        }
        this.advance();
        return { type: NodeType.BLOCK, body, loc: locOf(open) };
    }

    // ---------- выражения ----------

    private parseExpression(): ASTNode {
        return this.parseAssignment();
    }

    /** Присваивание правоассоциативно: a = b = 1. */
    private parseAssignment(): ASTNode {
        const left = this.parseBinary(0);
        const assignToken = this.match(TokenType.OPERATOR, C.ASSIGN);
        if (!assignToken) return left;
        if (left.type !== NodeType.IDENTIFIER && left.type !== NodeType.MEMBER_EXPR) {
            throw this.error("Нельзя присвоить значение этому выражению: слева от '=' должно быть имя, obj.prop или obj[key]", assignToken);
        }
        const right = this.parseAssignment();
        return { type: NodeType.ASSIGNMENT_EXPR, left, right, loc: locOf(assignToken) };
    }

    private parseBinary(level: number): ASTNode {
        if (level === BINARY_LEVELS.length) return this.parseUnary();
        const operators = BINARY_LEVELS[level];
        let left = this.parseBinary(level + 1);
        while (this.currentToken.type === TokenType.OPERATOR && operators.includes(this.currentToken.value)) {
            const op = this.advance();
            const right = this.parseBinary(level + 1);
            left = { type: NodeType.BINARY_EXPR, operator: op.value, left, right, loc: locOf(op) };
        }
        return left;
    }

    private parseUnary(): ASTNode {
        const op = this.match(TokenType.OPERATOR, '-') ?? this.match(TokenType.OPERATOR, '!');
        if (op) return { type: NodeType.UNARY_EXPR, operator: op.value, argument: this.parseUnary(), loc: locOf(op) };
        return this.parsePostfix(this.parsePrimary());
    }

    private parsePrimary(): ASTNode {
        const token = this.currentToken;
        const loc = locOf(token);

        switch (token.type) {
            case TokenType.NUMBER:
                this.advance();
                return { type: NodeType.LITERAL, value: Number(token.value), loc };
            case TokenType.STRING:
                this.advance();
                return { type: NodeType.LITERAL, value: token.value, loc };
            case TokenType.IDENTIFIER:
                this.advance();
                return { type: NodeType.IDENTIFIER, name: token.value, loc };
            case TokenType.KEYWORD: {
                const literal = LITERAL_KEYWORD_VALUES.get(token.value);
                if (literal !== undefined) {
                    this.advance();
                    return { type: NodeType.LITERAL, value: literal, loc };
                }
                if (token.value === C.KEYWORDS.CREA) return this.parseCreate();
                // scribe — встроенная функция печати, ведёт себя как обычное имя
                if (token.value === C.KEYWORDS.SCRIBE) {
                    this.advance();
                    return { type: NodeType.IDENTIFIER, name: token.value, loc };
                }
                break;
            }
            case TokenType.PUNCTUATION:
                if (token.value === C.OPEN_PAREN) {
                    this.advance();
                    const expr = this.parseExpression();
                    this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
                    return expr;
                }
                break;
        }
        throw this.error(`Ожидалось выражение, а встретилось ${describeToken(token)}`);
    }

    /**
     * crea Res( name : "Latona", "k" + 1 : v, ... ) — объект из пар ключ : значение.
     *   Голое имя перед ':' — строковый ключ (name : v ≡ "name" : v).
     * crea Series( a, b, ... ) — массив.
     */
    private parseCreate(): CreateExpressionNode {
        const loc = locOf(this.expect(TokenType.KEYWORD, C.KEYWORDS.CREA));
        const classToken = this.expect(TokenType.IDENTIFIER);
        this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);

        if (classToken.value === C.CLASS_SERIES) {
            const elements = this.parseCommaList(() => this.parseExpression());
            return { type: NodeType.CREATE_EXPRESSION, className: 'Series', elements, loc };
        }
        if (classToken.value === C.CLASS_RES) {
            const properties = this.parseCommaList((): Property => {
                let key: ASTNode;
                if (this.check(TokenType.IDENTIFIER) && this.peek().type === TokenType.PUNCTUATION && this.peek().value === C.COLON) {
                    const id = this.advance();
                    key = { type: NodeType.LITERAL, value: id.value, loc: locOf(id) };
                } else {
                    key = this.parseExpression();
                }
                this.expect(TokenType.PUNCTUATION, C.COLON);
                return { key, value: this.parseExpression() };
            });
            return { type: NodeType.CREATE_EXPRESSION, className: 'Res', properties, loc };
        }
        throw this.error(`Неизвестный тип '${classToken.value}' для crea: ожидается ${C.CLASS_RES} или ${C.CLASS_SERIES}`, classToken);
    }

    /** Список через запятую до ')' включительно (открывающая скобка уже съедена). */
    private parseCommaList<T>(parseItem: () => T): T[] {
        const items: T[] = [];
        if (!this.checkPunct(C.CLOSE_PAREN)) {
            do {
                items.push(parseItem());
            } while (this.match(TokenType.PUNCTUATION, C.COMMA));
        }
        this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
        return items;
    }

    /** Постфиксные цепочки после любого первичного выражения: o.a["b"].c(1)(2) */
    private parsePostfix(base: ASTNode): ASTNode {
        for (;;) {
            const token = this.currentToken;
            const loc = locOf(token);
            if (this.match(TokenType.PUNCTUATION, C.DOT)) {
                const prop = this.expect(TokenType.IDENTIFIER);
                base = { type: NodeType.MEMBER_EXPR, object: base, property: { type: NodeType.IDENTIFIER, name: prop.value, loc: locOf(prop) }, computed: false, loc };
            } else if (this.match(TokenType.PUNCTUATION, C.OPEN_BRACKET)) {
                const property = this.parseExpression();
                this.expect(TokenType.PUNCTUATION, C.CLOSE_BRACKET);
                base = { type: NodeType.MEMBER_EXPR, object: base, property, computed: true, loc };
            } else if (this.match(TokenType.PUNCTUATION, C.OPEN_PAREN)) {
                const args = this.parseCommaList(() => this.parseExpression());
                base = { type: NodeType.CALL_EXPR, callee: base, arguments: args, loc };
            } else {
                return base;
            }
        }
    }
}

const LITERAL_KEYWORD_VALUES = new Map<string, LiteralValue>([
    [C.KEYWORDS.VERUM, true],
    [C.KEYWORDS.FALSUM, false],
    [C.KEYWORDS.NIHIL, null],
]);

function locOf(token: Token): SourceLoc {
    return { line: token.line, col: token.col };
}

function describeType(type: TokenType): string {
    switch (type) {
        case TokenType.IDENTIFIER: return 'имя';
        case TokenType.NUMBER: return 'число';
        case TokenType.STRING: return 'строка';
        case TokenType.EOF: return 'конец файла';
        default: return type;
    }
}

function describeToken(token: Token): string {
    switch (token.type) {
        case TokenType.EOF: return 'конец файла';
        case TokenType.STRING: return `строка ${JSON.stringify(token.value)}`;
        case TokenType.KEYWORD: return `ключевое слово '${token.value}'`;
        default: return `'${token.value}'`;
    }
}
