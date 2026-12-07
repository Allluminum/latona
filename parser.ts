// parser.ts — рекурсивный спуск: токены → AST (см. ast.ts).
import { Lexer, TokenType, type Token, type TemplateExpressionSource } from './lexer.js';
import { CompileError, type SourceLoc } from './diagnostics.js';
import {
    NodeType, type ASTNode, type ProgramNode, type BlockNode, type DeclarationNode,
    type FunctionDeclNode, type IfStatementNode, type WhileStatementNode, type ForStatementNode,
    type ReturnStatementNode, type CreateExpressionNode, type ForOfStatementNode, type TryStatementNode, type FunctionExprNode,
    type TemplateLiteralNode, type ClassDeclNode, type MethodNode, type NewExprNode, type MatchNode, type MatchCase,
    type PatternNode, type Param, type TypeNode, type Property, type LiteralValue
} from './ast.js';
import * as C from './constants.js';

// Типы AST исторически импортировались из parser.js — оставляем реэкспорт.
export * from './ast.js';

/** Уровни бинарных операторов, от низшего приоритета к высшему. Все левоассоциативные. */
const BINARY_LEVELS: readonly (readonly string[])[] = [
    ['||'],
    ['&&'],
    ['==', '!='],
    ['<', '>', '<=', '>=', C.KEYWORDS.EST],
    ['+', '-'],
    ['*', '/', '%'],
];

export interface ParserOptions {
    /** Печатать токены в консоль (отладочный лог). По умолчанию включено. */
    debugTokens?: boolean;
    /** Позиция начала source в файле (для выражений внутри ${...}). */
    start?: SourceLoc;
    /** Разбирается подстановка ${...}: конец исходника — это '}', а не конец файла. */
    interpolation?: boolean;
}

export class Parser {
    private tokens: Token[] = [];
    private pos = 0;
    private currentToken: Token;
    private readonly interpolation: boolean;
    /** Условие casus ... si <условие> => : на верхнем уровне условия `(...) =>` — это не лямбда, а стрелка ветки. */
    private noArrowOnce = false;

    constructor(source: string, options: ParserOptions = {}) {
        this.interpolation = options.interpolation ?? false;
        const lexer = new Lexer(source, options.start);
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
            throw this.error(`Ожидалось ${what}, а встретилось ${this.describe(this.currentToken)}`);
        }
        return token;
    }

    private describe(token: Token): string {
        return this.interpolation && token.type === TokenType.EOF ? "конец подстановки '}'" : describeToken(token);
    }

    private error(message: string, token: Token = this.currentToken): CompileError {
        return CompileError.at(message, locOf(token));
    }

    /** `;` между инструкциями необязательна: перевод строки тоже разделяет инструкции. */
    private optionalSemicolon(): void {
        this.match(TokenType.PUNCTUATION, C.SEMICOLON);
    }

    // ---------- инструкции ----------

    /** Ровно одно выражение на весь исходник — для подстановок ${...}. */
    public parseStandaloneExpression(): ASTNode {
        const expr = this.parseExpression();
        if (!this.check(TokenType.EOF)) throw this.error(`Лишнее в подстановке \${...}: ${describeToken(this.currentToken)}`);
        return expr;
    }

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
                    // functio имя(...) — объявление; functio (...) { } — выражение (например, сразу вызываемое)
                    if (this.peek().type === TokenType.IDENTIFIER) return this.parseFunctionDeclaration();
                    break;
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
                case C.KEYWORDS.GENUS:
                    return this.parseClassDeclaration();
                case C.KEYWORDS.ELIGE:
                    return this.parseMatch(NodeType.MATCH_STATEMENT);
                case C.KEYWORDS.CASUS:
                    throw this.error("'casus' вне elige: ветки пишутся внутри elige (x) { casus ... => ... }");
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
        const typeAnnotation = this.parseOptionalTypeAnnotation();
        if (!this.match(TokenType.OPERATOR, C.ASSIGN)) {
            throw this.error(`Объявление '${nameToken.value}' должно иметь инициализатор: ${kindToken.value} ${nameToken.value} = ...`);
        }
        const initializer = this.parseExpression();
        if (inForHeader) this.expect(TokenType.PUNCTUATION, C.SEMICOLON);
        else this.optionalSemicolon();
        return { type: NodeType.DECLARATION, kind: kindToken.value, name: nameToken.value, initializer, typeAnnotation, loc: locOf(nameToken) };
    }

    private parseFunctionDeclaration(): FunctionDeclNode {
        this.expect(TokenType.KEYWORD, C.KEYWORDS.FUNCTIO);
        const nameToken = this.expect(TokenType.IDENTIFIER);
        const params = this.parseParams();
        const returnType = this.parseOptionalTypeAnnotation();
        const body = this.parseBlock();
        return { type: NodeType.FUNCTION_DECL, name: nameToken.value, params, returnType, body, loc: locOf(nameToken) };
    }

    /** genus Nomen [ex Parens] { methodus(a) { ... } ... } */
    private parseClassDeclaration(): ClassDeclNode {
        this.expect(TokenType.KEYWORD, C.KEYWORDS.GENUS);
        const nameToken = this.expect(TokenType.IDENTIFIER);
        let superClass: ClassDeclNode['superClass'] = null;
        if (this.match(TokenType.KEYWORD, C.KEYWORDS.EX)) {
            const parent = this.expect(TokenType.IDENTIFIER);
            superClass = { type: NodeType.IDENTIFIER, name: parent.value, loc: locOf(parent) };
        }
        const open = this.expect(TokenType.PUNCTUATION, C.OPEN_BRACE);
        const methods: MethodNode[] = [];
        while (!this.checkPunct(C.CLOSE_BRACE)) {
            if (this.check(TokenType.EOF)) throw this.error(`genus не закрыт: нет '}' для '{' в строке ${open.line}`, open);
            // communis — модификатор, только если за ним имя метода: метод с именем communis() тоже возможен
            const isStatic = this.currentToken.type === TokenType.IDENTIFIER && this.currentToken.value === C.STATIC_MODIFIER
                && this.isPropertyName(this.peek()) && this.peek(2).type === TokenType.PUNCTUATION && this.peek(2).value === C.OPEN_PAREN;
            if (isStatic) this.advance();
            const isMethodStart = this.isPropertyName(this.currentToken) && this.peek().type === TokenType.PUNCTUATION && this.peek().value === C.OPEN_PAREN;
            if (!isMethodStart) {
                throw this.error(`В теле genus ожидался метод: имя(параметры) { ... }, а встретилось ${this.describe(this.currentToken)}`);
            }
            const methodName = this.advance();
            const params = this.parseParams();
            const returnType = this.parseOptionalTypeAnnotation();
            const body = this.parseBlock();
            methods.push({ name: methodName.value, params, returnType, body, isStatic, loc: locOf(methodName) });
        }
        this.advance();
        return { type: NodeType.CLASS_DECL, name: nameToken.value, superClass, methods, loc: locOf(nameToken) };
    }

    /** elige (subject) { casus образец [si условие] => тело ... } */
    private parseMatch(type: NodeType.MATCH_STATEMENT | NodeType.MATCH_EXPR): MatchNode {
        const loc = locOf(this.expect(TokenType.KEYWORD, C.KEYWORDS.ELIGE));
        const subject = this.parseParenCondition();
        const open = this.expect(TokenType.PUNCTUATION, C.OPEN_BRACE);
        const cases: MatchCase[] = [];
        while (!this.checkPunct(C.CLOSE_BRACE)) {
            if (this.check(TokenType.EOF)) throw this.error(`elige не закрыт: нет '}' для '{' в строке ${open.line}`, open);
            const caseLoc = locOf(this.expect(TokenType.KEYWORD, C.KEYWORDS.CASUS));
            const pattern = this.parsePattern();
            let guard: ASTNode | null = null;
            if (this.match(TokenType.KEYWORD, C.KEYWORDS.SI)) {
                this.noArrowOnce = true;
                guard = this.parseExpression();
            }
            this.expect(TokenType.OPERATOR, C.ARROW);
            let body: ASTNode;
            if (this.checkPunct(C.OPEN_BRACE)) {
                if (type === NodeType.MATCH_EXPR) {
                    throw this.error('В elige-выражении ветка должна быть выражением; блок { ... } — только когда elige стоит отдельной инструкцией');
                }
                body = this.parseBlock();
            } else {
                body = this.parseExpression();
            }
            // ветки разделяются переводом строки, ';' или ','
            if (!this.match(TokenType.PUNCTUATION, C.COMMA)) this.optionalSemicolon();
            cases.push({ pattern, guard, body, loc: caseLoc });
        }
        this.advance();
        if (cases.length === 0) throw this.error('В elige нужна хотя бы одна ветка casus', open);
        return { type, subject, cases, loc };
    }

    /** образец ('|' образец)* */
    private parsePattern(): PatternNode {
        const first = this.parseSinglePattern();
        if (!this.check(TokenType.OPERATOR, '|')) return first;
        const alternatives = [first];
        while (this.match(TokenType.OPERATOR, '|')) alternatives.push(this.parseSinglePattern());
        return { kind: 'or', alternatives, loc: first.loc };
    }

    private parseSinglePattern(): PatternNode {
        const token = this.currentToken;
        const loc = locOf(token);
        if (token.type === TokenType.NUMBER) {
            this.advance();
            return { kind: 'literal', value: Number(token.value), loc };
        }
        if (this.check(TokenType.OPERATOR, '-') && this.peek().type === TokenType.NUMBER) {
            this.advance();
            return { kind: 'literal', value: -Number(this.advance().value), loc };
        }
        if (token.type === TokenType.STRING) {
            this.advance();
            return { kind: 'literal', value: token.value, loc };
        }
        if (token.type === TokenType.KEYWORD && LITERAL_KEYWORD_VALUES.has(token.value)) {
            this.advance();
            return { kind: 'literal', value: LITERAL_KEYWORD_VALUES.get(token.value) ?? null, loc };
        }
        if (token.type === TokenType.IDENTIFIER) {
            this.advance();
            if (!this.checkPunct(C.OPEN_PAREN)) {
                return token.value === C.WILDCARD ? { kind: 'wildcard', loc } : { kind: 'binding', name: token.value, loc };
            }
            this.advance(); // (
            if (token.value === C.CLASS_SERIES) return this.parseArrayPattern(loc);
            const className = token.value === C.CLASS_RES ? null : { type: NodeType.IDENTIFIER, name: token.value, loc } as const;
            const properties = this.parseCommaList(() => {
                const keyToken = this.currentToken;
                if (!this.isPropertyName(keyToken)) throw this.error(`Ожидалось имя свойства, а встретилось ${this.describe(keyToken)}`);
                this.advance();
                if (this.match(TokenType.PUNCTUATION, C.COLON)) return { key: keyToken.value, pattern: this.parsePattern() };
                // голое _ — «что угодно»: Canis(_) ≡ Canis() (свойство с именем _ — явно: _ : образец)
                if (keyToken.type === TokenType.IDENTIFIER && keyToken.value === C.WILDCARD) return null;
                // сокращение: Res(nomen) ≡ Res(nomen : nomen)
                if (keyToken.type !== TokenType.IDENTIFIER) {
                    throw this.error(`Сокращение без ':' возможно только для имени: ${keyToken.value} : образец`, keyToken);
                }
                return { key: keyToken.value, pattern: { kind: 'binding', name: keyToken.value, loc: locOf(keyToken) } as PatternNode };
            }).filter(p => p !== null);
            return { kind: 'object', className, properties, loc };
        }
        if (token.type === TokenType.TEMPLATE) throw this.error('В образце не может быть подстановок ${...}');
        throw this.error(`Ожидался образец (литерал, имя, _, Res(...), Series(...), Genus(...)), а встретилось ${this.describe(token)}`);
    }

    /** Series(a, b, ...reliqua) — '(' уже съедена. */
    private parseArrayPattern(loc: SourceLoc): PatternNode {
        const elements: PatternNode[] = [];
        let rest: string | null = null;
        if (!this.checkPunct(C.CLOSE_PAREN)) {
            do {
                if (rest !== null) throw this.error('...остаток должен быть последним в Series(...)');
                if (this.isSpread()) {
                    this.advance(); this.advance(); this.advance();
                    rest = this.expect(TokenType.IDENTIFIER).value;
                } else {
                    elements.push(this.parsePattern());
                }
            } while (this.match(TokenType.PUNCTUATION, C.COMMA));
        }
        this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
        return { kind: 'array', elements, rest, loc };
    }

    /** `...` — три точки подряд. */
    private isSpread(): boolean {
        const [a, b, c] = [this.currentToken, this.peek(1), this.peek(2)];
        return [a, b, c].every(t => t.type === TokenType.PUNCTUATION && t.value === C.DOT)
            && b.line === a.line && b.col === a.col + 1 && c.line === a.line && c.col === a.col + 2;
    }

    /** (a, b: Numerus, c) */
    private parseParams(): Param[] {
        this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);
        return this.parseCommaList(() => {
            const nameToken = this.expect(TokenType.IDENTIFIER);
            return this.paramFrom(nameToken, this.parseOptionalTypeAnnotation());
        });
    }

    private paramFrom(token: Token, type: TypeNode | null): Param {
        return { name: token.value, type, loc: locOf(token) };
    }

    // ---------- типы ----------

    /** `: Тип` после имени или списка параметров (необязательно). */
    private parseOptionalTypeAnnotation(): TypeNode | null {
        return this.match(TokenType.PUNCTUATION, C.COLON) ? this.parseType() : null;
    }

    /** Тип ('|' Тип)* */
    private parseType(): TypeNode {
        const first = this.parsePrimaryType();
        if (!this.check(TokenType.OPERATOR, '|')) return first;
        const types = [first];
        while (this.match(TokenType.OPERATOR, '|')) types.push(this.parsePrimaryType());
        return { kind: 'union', types, loc: first.loc };
    }

    /** Имя | Series<Тип> | Functio(Тип, ...): Тип | (Тип) */
    private parsePrimaryType(): TypeNode {
        if (this.match(TokenType.PUNCTUATION, C.OPEN_PAREN)) {
            const inner = this.parseType();
            this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
            return inner;
        }
        if (!this.check(TokenType.IDENTIFIER)) {
            throw this.error(`Ожидался тип (Numerus, Textus, Logicum, Nihil, Quodvis, Res, Series<…>, Functio(…), имя genus), а встретилось ${this.describe(this.currentToken)}`);
        }
        const nameToken = this.advance();
        const loc = locOf(nameToken);
        if (nameToken.value === C.CLASS_SERIES && this.match(TokenType.OPERATOR, '<')) {
            const element = this.parseType();
            this.expect(TokenType.OPERATOR, '>');
            return { kind: 'series', element, loc };
        }
        if (nameToken.value === C.TYPE_FUNCTIO && this.match(TokenType.PUNCTUATION, C.OPEN_PAREN)) {
            const params = this.parseCommaList(() => this.parseType());
            const returns = this.parseOptionalTypeAnnotation();
            return { kind: 'function', params, returns, loc };
        }
        return { kind: 'name', name: nameToken.value, loc };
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

    /** Уровень присваивания: лямбда, `a = b = 1` (правоассоциативно), `x += 1`, тернарный оператор. */
    private parseAssignment(): ASTNode {
        const arrowAllowed = !this.noArrowOnce;
        this.noArrowOnce = false; // только для самого внешнего уровня, вложенные лямбды разрешены
        if (arrowAllowed && this.isArrowStart()) return this.parseArrow();
        const left = this.parseConditional();
        const op = this.currentToken;
        if (op.type !== TokenType.OPERATOR || !C.ASSIGN_OPERATORS.has(op.value)) return left;
        this.advance();
        if (left.type !== NodeType.IDENTIFIER && left.type !== NodeType.MEMBER_EXPR) {
            throw this.error(`Нельзя присвоить значение этому выражению: слева от '${op.value}' должно быть имя, obj.prop или obj[key]`, op);
        }
        const right = this.parseAssignment();
        return { type: NodeType.ASSIGNMENT_EXPR, operator: op.value, left, right, loc: locOf(op) };
    }

    /** test ? a : b — ветки разбираются как полные выражения, поэтому a ? b : c ? d : e группируется справа. */
    private parseConditional(): ASTNode {
        const test = this.parseBinary(0);
        const question = this.match(TokenType.OPERATOR, C.QUESTION);
        if (!question) return test;
        const consequent = this.parseAssignment();
        this.expect(TokenType.PUNCTUATION, C.COLON);
        const alternate = this.parseAssignment();
        return { type: NodeType.CONDITIONAL_EXPR, test, consequent, alternate, loc: locOf(question) };
    }

    /** `x =>` или `( ... ) =>` — смотрим вперёд до парной скобки, ничего не съедая. */
    private isArrowStart(): boolean {
        if (this.check(TokenType.IDENTIFIER)) return this.peek().type === TokenType.OPERATOR && this.peek().value === C.ARROW;
        if (!this.checkPunct(C.OPEN_PAREN)) return false;
        let depth = 0;
        for (let i = this.pos; i < this.tokens.length; i++) {
            const t = this.tokens[i];
            if (t.type === TokenType.EOF) return false;
            if (t.type !== TokenType.PUNCTUATION) continue;
            if (t.value === C.OPEN_PAREN) depth++;
            else if (t.value === C.CLOSE_PAREN && --depth === 0) {
                const next = this.tokens[i + 1];
                return next?.type === TokenType.OPERATOR && next.value === C.ARROW;
            }
        }
        return false;
    }

    /** x => выражение, (a, b) => выражение, (a) => { инструкции } */
    private parseArrow(): FunctionExprNode {
        const loc = locOf(this.currentToken);
        const params = this.check(TokenType.IDENTIFIER) ? [this.paramFrom(this.advance(), null)] : this.parseParams();
        this.expect(TokenType.OPERATOR, C.ARROW);
        const body = this.checkPunct(C.OPEN_BRACE) ? this.parseBlock() : this.parseAssignment();
        return { type: NodeType.FUNCTION_EXPR, name: null, params, returnType: null, body, arrow: true, loc };
    }

    /** functio [имя](a, b) { ... } в позиции выражения; имя видно только внутри (для рекурсии). */
    private parseFunctionExpression(): FunctionExprNode {
        const loc = locOf(this.expect(TokenType.KEYWORD, C.KEYWORDS.FUNCTIO));
        const name = this.check(TokenType.IDENTIFIER) ? this.advance().value : null;
        const params = this.parseParams();
        const returnType = this.parseOptionalTypeAnnotation();
        const body = this.parseBlock();
        return { type: NodeType.FUNCTION_EXPR, name, params, returnType, body, arrow: false, loc };
    }

    private parseBinary(level: number): ASTNode {
        if (level === BINARY_LEVELS.length) return this.parseUnary();
        const operators = BINARY_LEVELS[level];
        let left = this.parseBinary(level + 1);
        while (this.isBinaryOperator(operators)) {
            const op = this.advance();
            const right = this.parseBinary(level + 1);
            left = { type: NodeType.BINARY_EXPR, operator: op.value, left, right, loc: locOf(op) };
        }
        return left;
    }

    /** Бинарные операторы — это OPERATOR-токены и ключевое слово est. */
    private isBinaryOperator(operators: readonly string[]): boolean {
        const t = this.currentToken;
        const isOperatorToken = t.type === TokenType.OPERATOR || (t.type === TokenType.KEYWORD && t.value === C.KEYWORDS.EST);
        return isOperatorToken && operators.includes(t.value);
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
            case TokenType.TEMPLATE:
                this.advance();
                return this.parseTemplate(token);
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
                if (token.value === C.KEYWORDS.FUNCTIO) return this.parseFunctionExpression();
                if (token.value === C.KEYWORDS.ELIGE) return this.parseMatch(NodeType.MATCH_EXPR);
                if (token.value === C.KEYWORDS.IPSE) {
                    this.advance();
                    return { type: NodeType.THIS_EXPR, loc };
                }
                if (token.value === C.KEYWORDS.SUPERIOR) {
                    this.advance();
                    if (!this.checkPunct(C.OPEN_PAREN) && !this.checkPunct(C.DOT)) {
                        throw this.error('superior можно только вызвать — superior(...) в initium — или обратиться к методу родителя: superior.methodus(...)', token);
                    }
                    return { type: NodeType.SUPER_EXPR, loc };
                }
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
        throw this.error(`Ожидалось выражение, а встретилось ${this.describe(token)}`);
    }

    /** Строка с подстановками: каждое ${...} разбирается отдельным парсером с позицией внутри файла. */
    private parseTemplate(token: Token): TemplateLiteralNode {
        const quasis: string[] = [];
        const expressions: ASTNode[] = [];
        for (const part of token.parts ?? []) {
            if (typeof part === 'string') quasis.push(part);
            else expressions.push(parseInterpolation(part));
        }
        return { type: NodeType.TEMPLATE_LITERAL, quasis, expressions, loc: locOf(token) };
    }

    /**
     * crea Res( name : "Latona", "k" + 1 : v, ... ) — объект из пар ключ : значение.
     *   Голое имя перед ':' — строковый ключ (name : v ≡ "name" : v).
     * crea Series( a, b, ... ) — массив.
     * crea Nomen( a, b ) — экземпляр genus (или встроенного класса JS: crea Date()).
     */
    private parseCreate(): CreateExpressionNode | NewExprNode {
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
                if (this.isPropertyName(this.currentToken) && this.peek().type === TokenType.PUNCTUATION && this.peek().value === C.COLON) {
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
        const args = this.parseCommaList(() => this.parseExpression());
        return { type: NodeType.NEW_EXPR, callee: { type: NodeType.IDENTIFIER, name: classToken.value, loc: locOf(classToken) }, arguments: args, loc };
    }

    /** Имя свойства: любое имя, в т.ч. ключевое слово (o.ex, crea Res(si : 1)), кроме verum/falsum/nihil. */
    private isPropertyName(token: Token): boolean {
        return token.type === TokenType.IDENTIFIER || (token.type === TokenType.KEYWORD && !LITERAL_KEYWORD_VALUES.has(token.value));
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
                if (!this.isPropertyName(this.currentToken)) {
                    throw this.error(`После '.' ожидалось имя свойства, а встретилось ${describeToken(this.currentToken)}`);
                }
                const prop = this.advance();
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

function parseInterpolation(part: TemplateExpressionSource): ASTNode {
    const loc = { line: part.line, col: part.col };
    if (part.source.trim() === '') throw CompileError.at('Пустая подстановка ${}', loc);
    return new Parser(part.source, { debugTokens: false, start: loc, interpolation: true }).parseStandaloneExpression();
}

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
