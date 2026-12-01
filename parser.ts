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
    // New for arrays feature (Etap 2)
    ARRAY_LITERAL = 'ArrayLiteral'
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
export interface CallExprNode { type: NodeType.CALL_EXPR; callee: string; arguments: ASTNode[]; }
export interface IdentifierNode { type: NodeType.IDENTIFIER; name: string; }
export interface LiteralNode { type: NodeType.LITERAL; value: string; }
export interface ArrayLiteralNode { type: NodeType.ARRAY_LITERAL; elements: ASTNode[]; }

export type ASTNode = ProgramNode | DeclarationNode | FunctionDeclNode | IfStatementNode | WhileStatementNode | ForStatementNode | ReturnStatementNode | ExpressionStatementNode | BlockNode | BinaryExprNode | UnaryExprNode | AssignmentExprNode | CallExprNode | IdentifierNode | LiteralNode | ArrayLiteralNode;

export class Parser {
    private tokens: Token[] = [];
    private pos = 0;
    private currentToken: Token;

    constructor(source: string) {
        const lexer = new Lexer(source);
        this.tokens = lexer.tokenize();
        console.log(this.tokens)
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
        if (C.KEYWORD_SET.has(value)) {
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
        let left = this.parseLogicalOr();
        if (this.match(TokenType.OPERATOR, C.ASSIGN)) {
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

        if (token.type === TokenType.NUMBER || token.type === TokenType.STRING) {
            this.advance();
            return { type: NodeType.LITERAL, value: token.value };
        }
        if (token.type === TokenType.KEYWORD && C.LITERAL_KEYWORDS.has(token.value)) {
            this.advance();
            return { type: NodeType.LITERAL, value: token.value };
        }

        // ←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←
        // Самое важное исправление: scribe теперь можно использовать как вызов
        if (token.type === TokenType.IDENTIFIER || (token.type === TokenType.KEYWORD && token.value === C.KEYWORDS.SCRIBE)) {
            const name = token.value;
            this.advance();

            if (this.match(TokenType.PUNCTUATION, C.OPEN_PAREN)) {
                const args: ASTNode[] = [];
                if (this.currentToken.value !== C.CLOSE_PAREN) {
                    do { args.push(this.parseExpression()); } while (this.match(TokenType.PUNCTUATION, C.COMMA));
                }
                this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
                return { type: NodeType.CALL_EXPR, callee: name, arguments: args };
            }
            return { type: NodeType.IDENTIFIER, name };
        }
        // ←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←

        if (this.match(TokenType.PUNCTUATION, C.OPEN_PAREN)) {
            const expr = this.parseExpression();
            this.expect(TokenType.PUNCTUATION, C.CLOSE_PAREN);
            return expr;
        }

        // Arrays support (feature flag ready; syntax always parsed for demo)
        if (this.match(TokenType.PUNCTUATION, '[')) {
            const elements: ASTNode[] = [];
            if (this.currentToken.value !== ']') {
                do {
                    elements.push(this.parseExpression());
                } while (this.match(TokenType.PUNCTUATION, ','));
            }
            this.expect(TokenType.PUNCTUATION, ']');
            return { type: NodeType.ARRAY_LITERAL, elements };
        }

        throw new Error(`Неожиданный токен: ${token.type} '${token.value}' (строка ${token.line})`);
    }
}