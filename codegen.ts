import { NodeType, type ASTNode, type ProgramNode, type BlockNode } from './parser.js';
// Note: ArrayLiteralNode / Create / Member / generalized Call handled via 'as any' for minimal change.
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
        let prefix = '';
        if (this.hasCreateOrMember(node)) {
            // Helper for crea Objectum(k, v, ...) — returns plain {} ; "new" feel kept in source via 'crea'
            prefix = `function Objectum(...args) {\n  const obj = {};\n  for (let i = 0; i < args.length; i += 2) {\n    if (i + 1 < args.length) obj[args[i]] = args[i + 1];\n  }\n  return obj;\n}\n\n`;
        }
        return prefix + node.body.map(stmt => this.generateStatement(stmt)).join('\n\n');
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
                const cargs = node.arguments.map((arg: ASTNode) => this.generateExpression(arg)).join(', ');
                const calleeNode = (node as any).callee;
                if (calleeNode && calleeNode.type === NodeType.IDENTIFIER && calleeNode.name === C.KEYWORDS.SCRIBE) {
                    return `console.log(${cargs})`;
                }
                const calleeCode = this.generateExpression(calleeNode);
                return `${calleeCode}(${cargs})`;

            // ArrayLiteral support
            case NodeType.ARRAY_LITERAL:
                const elems = (node as any).elements.map((e: ASTNode) => this.generateExpression(e)).join(', ');
                return `[${elems}]`;

            // Objects (второй вариант): crea Objectum( "name" : "Latona", ... )
            // Пары properties, flatten в helper.
            case NodeType.CREATE_EXPRESSION:
                const cr = node as any;
                const flat: string[] = [];
                for (const p of (cr.properties || [])) {
                    flat.push(this.generateExpression(p.key));
                    flat.push(this.generateExpression(p.value));
                }
                return `Objectum(${flat.join(', ')})`;

            // Member access: dot and computed []
            case NodeType.MEMBER_EXPR:
                const m = node as any;
                const objCode = this.generateExpression(m.object);
                if (m.computed) {
                    return `${objCode}[${this.generateExpression(m.property)}]`;
                } else {
                    const propName = m.property && m.property.name ? m.property.name : this.generateExpression(m.property);
                    return `${objCode}.${propName}`;
                }

            default:
                throw new Error(`Неизвестный тип выражения: ${(node as any).type}`);
        }
    }

    // Detect if we need to emit Objectum helper (conditional, so old examples without objects keep old output)
    private hasCreateOrMember(node: ASTNode): boolean {
        const n: any = node;
        if (!n) return false;
        if (n.type === NodeType.CREATE_EXPRESSION || n.type === NodeType.MEMBER_EXPR) return true;
        if (n.type === NodeType.CALL_EXPR) {
            if (this.hasCreateOrMember(n.callee)) return true;
            if (Array.isArray(n.arguments)) for (const a of n.arguments) if (this.hasCreateOrMember(a)) return true;
        }
        if (n.expression && this.hasCreateOrMember(n.expression)) return true; // ExpressionStatement (after hoisting assign right may hold Create)
        if (n.initializer && this.hasCreateOrMember(n.initializer)) return true;
        if (Array.isArray(n.arguments)) for (const a of n.arguments) if (this.hasCreateOrMember(a)) return true;
        if (Array.isArray(n.properties)) {
            for (const p of n.properties) {
                if (this.hasCreateOrMember(p.key)) return true;
                if (this.hasCreateOrMember(p.value)) return true;
            }
        }
        if (n.object && this.hasCreateOrMember(n.object)) return true;
        if (n.property && this.hasCreateOrMember(n.property)) return true;
        if (Array.isArray(n.body)) for (const b of n.body) if (this.hasCreateOrMember(b)) return true;
        if (n.left && this.hasCreateOrMember(n.left)) return true;
        if (n.right && this.hasCreateOrMember(n.right)) return true;
        if (n.argument && this.hasCreateOrMember(n.argument)) return true;
        if (n.condition && this.hasCreateOrMember(n.condition)) return true;
        if (n.thenBranch && this.hasCreateOrMember(n.thenBranch)) return true;
        if (n.elseBranch && this.hasCreateOrMember(n.elseBranch)) return true;
        if (n.init && this.hasCreateOrMember(n.init)) return true;
        if (n.increment && this.hasCreateOrMember(n.increment)) return true;
        // recurse into array elements (for crea pair arrays [k, v] that may contain nested crea)
        if (n.type === NodeType.ARRAY_LITERAL && Array.isArray(n.elements)) {
            for (const e of n.elements) if (this.hasCreateOrMember(e)) return true;
        }
        return false;
    }
}