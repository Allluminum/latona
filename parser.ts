import { Lexer, TokenType, Token } from './lexer.js';
import * as C from './constants.js';

export enum NodeType {
    PROGRAM = 'Program',
    DECLARATION = 'Declaration',
    FUNCTION_DECL = 'FunctionDeclaration',
    IF_STATEMENT = 'IfStatement',
    WHILE_STATEMENT = 'WhileStatement',
    FOR_STATEMENT = 'ForStatement',
    RETURN_STATEMENT = 'ReturnStatement',
    EXPRESSION_STATEMENT = 'ExpressionStatement',
    BLOCK = 'Block',
    BINARY_EXPR = 'BinaryExpression',
    UNARY_EXPR = 'UnaryExpression',
    ASSIGNMENT_EXPR = 'AssignmentExpression',
    CALL_EXPR = 'CallExpression',
    IDENTIFIER = 'Identifier',
    LITERAL = 'Literal',
    // Objects via crea + member access + method calls (core language, no flag)
    CREATE_EXPRESSION = 'CreateExpression',
    MEMBER_EXPR = 'MemberExpression'
}

export interface ProgramNode { type: NodeType.PROGRAM; body: ASTNode[]; }
export interface DeclarationNode { type: NodeType.DECLARATION; kind: string; name: string; initializer?: ASTNode; }
export interface FunctionDeclNode { type: NodeType.FUNCTION_DECL; name: string; params: string[]; body: BlockNode; }
export interface IfStatementNode { type: NodeType.IF_STATEMENT; condition: ASTNode; thenBranch: BlockNode; elseBranch: BlockNode | null; }
export interface WhileStatementNode { type: NodeType.WHILE_STATEMENT; condition: ASTNode; body: BlockNode; }
export interface ForStatementNode { type: NodeType.FOR_STATEMENT; init: ASTNode | null; condition: ASTNode | null; increment: ASTNode | null; body: BlockNode; }
export interface ReturnStatementNode { type: NodeType.RETURN_STATEMENT; argument: ASTNode; }
export interface ExpressionStatementNode { type: NodeType.EXPRESSION_STATEMENT; expression: ASTNode; }
export interface BlockNode { type: NodeType.BLOCK; body: ASTNode[]; }
export interface BinaryExprNode { type: NodeType.BINARY_EXPR; operator: string; left: ASTNode; right: ASTNode; }
export interface UnaryExprNode { type: NodeType.UNARY_EXPR; operator: string; argument: ASTNode; }
export interface AssignmentExprNode { type: NodeType.ASSIGNMENT_EXPR; left: ASTNode; right: ASTNode; }
export interface CallExprNode { type: NodeType.CALL_EXPR; callee: ASTNode; arguments: ASTNode[]; } // generalized: callee can be Identifier or MemberExpr (for o.method() / o["meth"]())
export interface IdentifierNode { type: NodeType.IDENTIFIER; name: string; }
/** Значение литерала уже типизировано: number, string, boolean (verum/falsum) или null (nihil). */
export type LiteralValue = number | string | boolean | null;
export interface LiteralNode { type: NodeType.LITERAL; value: LiteralValue; }

// Objects support
// Creation syntax: crea Res( "name" : "Latona", "year" : 2026, "greet" : saluto, ... )
// Пары key : value внутри ( ). Ключ и значение — любые выражения (в т.ч. nested, функции).
export interface CreateExpressionNode { 
  type: NodeType.CREATE_EXPRESSION; 
  className: string; 
  properties: Array<{ key: ASTNode; value: ASTNode }>; 
}
export interface MemberExpressionNode { type: NodeType.MEMBER_EXPR; object: ASTNode; property: ASTNode; computed: boolean; }

export type ASTNode = ProgramNode | DeclarationNode | FunctionDeclNode | IfStatementNode | WhileStatementNode | ForStatementNode | ReturnStatementNode | ExpressionStatementNode | BlockNode | BinaryExprNode | UnaryExprNode | AssignmentExprNode | CallExprNode | IdentifierNode | LiteralNode | CreateExpressionNode | MemberExpressionNode;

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
        if (lexError) {
            throw new Error(`${lexError.message ?? 'Ошибка лексера'} (строка ${lexError.line}, столбец ${lexError.col})`);
        }
        this.currentToken = this.tokens[0] || { type: TokenType.EOF, value: '', line: 1, col: 1 };
    }

    private advance(): void {
        this.pos++;
        this.currentToken = this.tokens[this.pos] || { type: TokenType.EOF, value: '', line: 1, col: 1 };
    }

    private match(type: TokenType, value: string | null = null): Token | null {
        const token = this.currentToken;
        if (token.type === type && (value === null || token.value === value)) {
            this.advance();
            return token;
        }
        return null;
    }

    private expect(type: TokenType, value: string | null = null): Token {
        const token = this.match(type, value);
        if (!token) {
            throw new Error(`Ожидался ${value ? `'${value}'` : type}, получено ${this.currentToken.type} '${this.currentToken.value}' (строка ${this.currentToken.line})`);
        }
        return token;
    }

    public parse(): ProgramNode {
        const body: ASTNode[] = [];
        while (this.currentToken.type !== TokenType.EOF) {
            body.push(this.parseStatement());
        }
        return { type: NodeType.PROGRAM, body };
    }

    private parseStatement(): ASTNode {
        const value = this.currentToken.value;
        if ((C.KEYWORD_SET as Set<string>).has(value)) {
            switch (value) {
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
            }
        }
        if (value === C.OPEN_BRACE) return this.parseBlock();

        const expr = this.parseExpression();
        this.match(TokenType.PUNCTUATION, C.SEMICOLON); //todo: зачем?
        return { type: NodeType.EXPRESSION_STATEMENT, expression: expr };
    }

    private parseDeclaration(): DeclarationNode {
        const kind = this.currentToken.value;
        this.advance();
        const name = this.expect(TokenType.IDENTIFIER).value;
        this.expect(TokenType.OPERATOR, C.ASSIGN);
        const initializer = this.parseExpression();
        this.match(TokenType.PUNCTUATION, C.SEMICOLON);
        return { type: NodeType.DECLARATION, kind, name, initializer };
    }

    private parseFunctionDeclaration(): FunctionDeclNode {
        this.expect(TokenType.KEYWORD, C.KEYWORDS.FUNCTIO);
        const name = this.expect(TokenType.IDENTIFIER).value;
        this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);
        const params: string[] = [];
        if (this.currentToken.value !== C.CLOSE_PAREN) {
            do { params.push(this.expect(TokenType.IDENTIFIER).value); } while (this.match(TokenType.PUNCTUATION, C.COMMA));
        }
        this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
        const body = this.parseBlock();
        return { type: NodeType.FUNCTION_DECL, name, params, body };
    }

    private parseIfStatement(): IfStatementNode {
        this.expect(TokenType.KEYWORD, C.KEYWORDS.SI);
        this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);
        const condition = this.parseExpression();
        this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
        const thenBranch = this.parseBlock();
        let elseBranch: BlockNode | null = null;
        if (this.match(TokenType.KEYWORD, C.KEYWORDS.ALIAS)) elseBranch = this.parseBlock();
        return { type: NodeType.IF_STATEMENT, condition, thenBranch, elseBranch };
    }

    private parseWhileStatement(): WhileStatementNode {
        this.expect(TokenType.KEYWORD, C.KEYWORDS.DUM);
        this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);
        const condition = this.parseExpression();
        this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
        const body = this.parseBlock();
        return { type: NodeType.WHILE_STATEMENT, condition, body };
    }

    private parseForStatement(): ForStatementNode {
        this.expect(TokenType.KEYWORD, C.KEYWORDS.PRO);
        this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);
        let init: ASTNode | null = null;
        if (this.currentToken.value === C.KEYWORDS.VARIA || this.currentToken.value === C.KEYWORDS.CONSTANS) {
            init = this.parseDeclaration();
        } else if (this.currentToken.type === TokenType.IDENTIFIER) {
            init = this.parseExpression();
            this.match(TokenType.PUNCTUATION, C.SEMICOLON);
        } else {
            this.match(TokenType.PUNCTUATION, C.SEMICOLON);
        }
        const condition = this.currentToken.value !== C.SEMICOLON ? this.parseExpression() : null;
        this.match(TokenType.PUNCTUATION, C.SEMICOLON);
        const increment = this.currentToken.value !== C.CLOSE_PAREN ? this.parseExpression() : null;
        this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
        const body = this.parseBlock();
        return { type: NodeType.FOR_STATEMENT, init, condition, increment, body };
    }

    private parseReturnStatement(): ReturnStatementNode {
        this.expect(TokenType.KEYWORD, C.KEYWORDS.REDDO);
        const argument = this.parseExpression();
        this.match(TokenType.PUNCTUATION, C.SEMICOLON);
        return { type: NodeType.RETURN_STATEMENT, argument };
    }

    private parseBlock(): BlockNode {
        this.expect(TokenType.PUNCTUATION, C.OPEN_BRACE);
        const body: ASTNode[] = [];
        while (this.currentToken.value !== C.CLOSE_BRACE && this.currentToken.type !== TokenType.EOF) {
            body.push(this.parseStatement());
        }
        this.expect(TokenType.PUNCTUATION, C.CLOSE_BRACE);
        return { type: NodeType.BLOCK, body };
    }

    private parseExpression(): ASTNode { return this.parseAssignment(); }

    private parseAssignment(): ASTNode {
        const left = this.parseLogicalOr();
        const assignToken = this.currentToken;
        if (this.match(TokenType.OPERATOR, C.ASSIGN)) {
            if (left.type !== NodeType.IDENTIFIER && left.type !== NodeType.MEMBER_EXPR) {
                throw new Error(`Нельзя присвоить значение этому выражению: слева от '=' должно быть имя, obj.prop или obj[key] (строка ${assignToken.line}, столбец ${assignToken.col})`);
            }
            const right = this.parseAssignment();
            return { type: NodeType.ASSIGNMENT_EXPR, left, right };
        }
        return left;
    }

    private parseLogicalOr(): ASTNode {
        let expr = this.parseLogicalAnd();
        while (this.match(TokenType.OPERATOR, '||')) {
            const right = this.parseLogicalAnd();
            expr = { type: NodeType.BINARY_EXPR, operator: '||', left: expr, right };
        }
        return expr;
    }

    private parseLogicalAnd(): ASTNode {
        let expr = this.parseEquality();
        while (this.match(TokenType.OPERATOR, '&&')) {
            const right = this.parseEquality();
            expr = { type: NodeType.BINARY_EXPR, operator: '&&', left: expr, right };
        }
        return expr;
    }

    private parseEquality(): ASTNode {
        let expr = this.parseComparison();
        while (true) {
            const op = this.match(TokenType.OPERATOR, '==') || this.match(TokenType.OPERATOR, '!=');
            if (!op) break;
            const right = this.parseComparison();
            expr = { type: NodeType.BINARY_EXPR, operator: op.value, left: expr, right };
        }
        return expr;
    }

    private parseComparison(): ASTNode {
        let expr = this.parseTerm();
        while (true) {
            const op = this.match(TokenType.OPERATOR, '<') || this.match(TokenType.OPERATOR, '>') ||
                this.match(TokenType.OPERATOR, '<=') || this.match(TokenType.OPERATOR, '>=');
            if (!op) break;
            const right = this.parseTerm();
            expr = { type: NodeType.BINARY_EXPR, operator: op.value, left: expr, right };
        }
        return expr;
    }

    private parseTerm(): ASTNode {
        let expr = this.parseFactor();
        while (true) {
            const op = this.match(TokenType.OPERATOR, '+') || this.match(TokenType.OPERATOR, '-');
            if (!op) break;
            const right = this.parseFactor();
            expr = { type: NodeType.BINARY_EXPR, operator: op.value, left: expr, right };
        }
        return expr;
    }

    private parseFactor(): ASTNode {
        let expr = this.parseUnary();
        while (true) {
            const op = this.match(TokenType.OPERATOR, '*') || this.match(TokenType.OPERATOR, '/') || this.match(TokenType.OPERATOR, '%');
            if (!op) break;
            const right = this.parseUnary();
            expr = { type: NodeType.BINARY_EXPR, operator: op.value, left: expr, right };
        }
        return expr;
    }

    private parseUnary(): ASTNode {
        const op = this.match(TokenType.OPERATOR, '-') || this.match(TokenType.OPERATOR, '!');
        if (op) {
            const argument = this.parseUnary();
            return { type: NodeType.UNARY_EXPR, operator: op.value, argument };
        }
        return this.parsePrimary();
    }

    private parsePrimary(): ASTNode {
        const token = this.currentToken;

        if (token.type === TokenType.NUMBER) {
            this.advance();
            return this.parseMemberOrCall({ type: NodeType.LITERAL, value: Number(token.value) });
        }
        if (token.type === TokenType.STRING) {
            this.advance();
            return this.parseMemberOrCall({ type: NodeType.LITERAL, value: token.value });
        }
        if (token.type === TokenType.KEYWORD && (C.LITERAL_KEYWORDS as Set<string>).has(token.value)) {
            this.advance();
            const value = token.value === C.KEYWORDS.VERUM ? true : token.value === C.KEYWORDS.FALSUM ? false : null;
            return this.parseMemberOrCall({ type: NodeType.LITERAL, value });
        }

        // crea Res( "name" : "Latona", "year" : 2026, greet : saluto, ... )
        // Пары key : value внутри ( ). key и value — любые выражения (parseExpression).
        // Поддерживает bare ID как ключ (будет Literal) или полные expr.
        //
        // crea Series( 1, 2, 3, ... )
        // Просто выражения через запятую (без ключей) — для массивов.
        if (token.type === TokenType.KEYWORD && token.value === C.KEYWORDS.CREA) {
            this.advance();
            const className = this.expect(TokenType.IDENTIFIER).value;
            this.expect(TokenType.PUNCTUATION, C.OPEN_PAREN);
            
            // Special case: crea Series(...) — массив, просто выражения через запятую
            if (className === 'Series') {
                const elements: ASTNode[] = [];
                if (this.currentToken.value !== C.CLOSE_PAREN) {
                    do {
                        elements.push(this.parseExpression());
                    } while (this.match(TokenType.PUNCTUATION, C.COMMA));
                }
                this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
                // Используем CreateExpression с пустыми ключами для Series
                const properties = elements.map(el => ({ key: { type: NodeType.LITERAL, value: 0 } as LiteralNode, value: el }));
                let create: ASTNode = { type: NodeType.CREATE_EXPRESSION, className: 'Series', properties } as CreateExpressionNode;
                return this.parseMemberOrCall(create);
            }
            
            // Default: crea Res(...) — объект, пары key : value
            const properties: Array<{ key: ASTNode; value: ASTNode }> = [];
            if (this.currentToken.value !== C.CLOSE_PAREN) {
                do {
                    // Поддержка shorthand: bare ID перед : означает строковый ключ
                    let key: ASTNode;
                    const t = this.currentToken;
                    if (t.type === TokenType.IDENTIFIER) {
                        const next = this.tokens[this.pos + 1];
                        if (next && next.type === TokenType.PUNCTUATION && next.value === ':') {
                            key = { type: NodeType.LITERAL, value: t.value } as LiteralNode;
                            this.advance(); // consume ID
                        } else {
                            key = this.parseExpression();
                        }
                    } else {
                        key = this.parseExpression();
                    }
                    this.expect(TokenType.PUNCTUATION, ':');
                    const value = this.parseExpression();
                    properties.push({ key, value });
                } while (this.match(TokenType.PUNCTUATION, C.COMMA));
            }
            this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
            let create: ASTNode = { type: NodeType.CREATE_EXPRESSION, className, properties } as CreateExpressionNode;
            return this.parseMemberOrCall(create);
        }

        // ID или scribe (как потенциальный callee)
        if (token.type === TokenType.IDENTIFIER || (token.type === TokenType.KEYWORD && token.value === C.KEYWORDS.SCRIBE)) {
            const name = token.value;
            this.advance();
            let expr: ASTNode = { type: NodeType.IDENTIFIER, name };
            return this.parseMemberOrCall(expr);
        }

        if (this.match(TokenType.PUNCTUATION, C.OPEN_PAREN)) {
            const expr = this.parseExpression();
            this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
            return this.parseMemberOrCall(expr);
        }

        throw new Error(`Неожиданный токен: ${token.type} '${token.value}' (строка ${token.line})`);
    }

    // Поддержка member access (.prop и ["key"]) и вызовов на них (в т.ч. методов)
    // Вызывается после любого base expr (ID, literal, crea, array, grouped).
    // Цепочки: o.prop[expr].meth() , o["meth"](arg) , (crea ...).k и т.д.
    private parseMemberOrCall(base: ASTNode): ASTNode {
        // eslint-disable-next-line no-constant-condition
        while (true) {
            if (this.match(TokenType.PUNCTUATION, C.DOT)) {
                const propName = this.expect(TokenType.IDENTIFIER).value;
                base = {
                    type: NodeType.MEMBER_EXPR,
                    object: base,
                    property: { type: NodeType.IDENTIFIER, name: propName } as IdentifierNode,
                    computed: false
                } as MemberExpressionNode;
                continue;
            }
            if (this.match(TokenType.PUNCTUATION, '[')) {
                const propExpr = this.parseExpression();
                this.expect(TokenType.PUNCTUATION, ']');
                base = {
                    type: NodeType.MEMBER_EXPR,
                    object: base,
                    property: propExpr,
                    computed: true
                } as MemberExpressionNode;
                continue;
            }
            if (this.match(TokenType.PUNCTUATION, C.OPEN_PAREN)) {
                const args: ASTNode[] = [];
                if (this.currentToken.value !== C.CLOSE_PAREN) {
                    do { args.push(this.parseExpression()); } while (this.match(TokenType.PUNCTUATION, C.COMMA));
                }
                this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
                base = {
                    type: NodeType.CALL_EXPR,
                    callee: base,
                    arguments: args
                } as CallExprNode;
                continue;
            }
            break;
        }
        return base;
    }
}