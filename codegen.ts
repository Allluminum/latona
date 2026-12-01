import { NodeType, type ASTNode, type ProgramNode, type BlockNode } from './parser.js';
// Note: ArrayLiteralNode is handled via 'as any' for minimal change; full typing can be added later.
import * as C from './constants.js';

export class CodeGenerator {
    private indentLevel = 0;

    private indent(): void { this.indentLevel++; }
    private dedent(): void { this.indentLevel--; }
    private getIndent(): string { return '  '.repeat(this.indentLevel); }

    public generate(ast: ASTNode): string {
        if (ast.type !== NodeType.PROGRAM) throw new Error('CodeGenerator ожидает Program');
        return this.generateProgram(ast as ProgramNode);
    }

    private generateProgram(node: ProgramNode): string {
        return node.body.map(stmt => this.generateStatement(stmt)).join('\n\n');
    }

    private generateStatement(node: ASTNode): string {
        switch (node.type) {
            case NodeType.DECLARATION: return this.generateDeclaration(node);
            case NodeType.FUNCTION_DECL: return this.generateFunctionDeclaration(node);
            case NodeType.IF_STATEMENT: return this.generateIfStatement(node);
            case NodeType.WHILE_STATEMENT: return this.generateWhileStatement(node);
            case NodeType.FOR_STATEMENT: return this.generateForStatement(node);
            case NodeType.RETURN_STATEMENT: return this.generateReturnStatement(node);
            case NodeType.EXPRESSION_STATEMENT: return this.generateExpression(node.expression) + ';';
            case NodeType.BLOCK: return this.generateBlock(node);
            default: throw new Error(`Неизвестный тип узла: ${(node as any).type}`);
        }
    }

    private generateDeclaration(node: any): string {
        const indent = this.getIndent();
        if (!node.initializer) {
            // поддержка var-hoist: чистая декларация без инициализатора (только для varia → let)
            return `${indent}let ${node.name};`;
        }
        const kind = node.kind === C.KEYWORDS.CONSTANS ? 'const' : 'let';
        return `${indent}${kind} ${node.name} = ${this.generateExpression(node.initializer)};`;
    }

    private generateFunctionDeclaration(node: any): string {
        const params = node.params.join(', ');
        const body = this.generateBlock(node.body);
        return `${this.getIndent()}function ${node.name}(${params}) ${body}`;
    }

    private generateIfStatement(node: any): string {
        let code = `${this.getIndent()}if (${this.generateExpression(node.condition)}) `;
        code += this.generateBlock(node.thenBranch);
        if (node.elseBranch) code += ` else ${this.generateBlock(node.elseBranch)}`;
        return code;
    }

    private generateWhileStatement(node: any): string {
        return `${this.getIndent()}while (${this.generateExpression(node.condition)}) ${this.generateBlock(node.body)}`;
    }

    private generateForStatement(node: any): string {
        let init = '';
        if (node.init) {
            if (node.init.type === NodeType.DECLARATION) init = this.generateDeclaration(node.init).slice(0, -1);
            else init = this.generateExpression(node.init);
        }
        const condition = node.condition ? this.generateExpression(node.condition) : '';
        const increment = node.increment ? this.generateExpression(node.increment) : '';
        return `${this.getIndent()}for (${init}; ${condition}; ${increment}) ${this.generateBlock(node.body)}`;
    }

    private generateReturnStatement(node: any): string {
        return `${this.getIndent()}return ${this.generateExpression(node.argument)};`;
    }

    private generateBlock(node: BlockNode): string {
        this.indent();
        const statements = node.body.map(stmt => this.generateStatement(stmt));
        this.dedent();
        return `{\n${statements.join('\n')}\n${this.getIndent()}}`;
    }

    private generateExpression(node: ASTNode): string {
        switch (node.type) {
            case NodeType.LITERAL:
                if (node.value === C.KEYWORDS.VERUM) return '"verum"';
                if (node.value === C.KEYWORDS.FALSUM) return '"falsum"';
                if (node.value === C.KEYWORDS.NIHIL) return '"nihil"';
                if (!isNaN(Number(node.value))) return node.value;
                return `"${node.value.replace(/"/g, '\\"')}"`;

            case NodeType.IDENTIFIER:
                return node.name;

            case NodeType.BINARY_EXPR:
                return `(${this.generateExpression(node.left)} ${node.operator} ${this.generateExpression(node.right)})`;

            case NodeType.UNARY_EXPR:
                return `(${node.operator}${this.generateExpression(node.argument)})`;

            case NodeType.ASSIGNMENT_EXPR:
                return `${this.generateExpression(node.left)} = ${this.generateExpression(node.right)}`;

            case NodeType.CALL_EXPR:
                const args = node.arguments.map((arg: ASTNode) => this.generateExpression(arg)).join(', ');
                if (node.callee === C.KEYWORDS.SCRIBE) return `console.log(${args})`;
                return `${node.callee}(${args})`;

            // New: ArrayLiteral support (arrays feature)
            case NodeType.ARRAY_LITERAL:
                const elems = (node as any).elements.map((e: ASTNode) => this.generateExpression(e)).join(', ');
                return `[${elems}]`;

            default:
                throw new Error(`Неизвестный тип выражения: ${(node as any).type}`);
        }
    }
}