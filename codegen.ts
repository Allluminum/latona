import { 
    NodeType, type ASTNode, type ProgramNode, type BlockNode,
    type DeclarationNode, type FunctionDeclNode, type IfStatementNode,
    type WhileStatementNode, type ForStatementNode, type ReturnStatementNode,
    type ExpressionStatementNode, type CallExprNode, type CreateExpressionNode,
    type MemberExpressionNode, type LiteralNode, type IdentifierNode,
    type BinaryExprNode, type UnaryExprNode, type AssignmentExprNode
} from './parser.js';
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
            // Helper for crea Res(k, v, ...) — returns plain {} ; "new" feel kept in source via 'crea'
            prefix = `function Res(...args) {\n  const obj = {};\n  for (let i = 0; i < args.length; i += 2) {\n    if (i + 1 < args.length) obj[args[i]] = args[i + 1];\n  }\n  return obj;\n}\n\n`;
        }
        return prefix + node.body.map(stmt => this.generateStatement(stmt)).join('\n\n');
    }

    private generateStatement(node: ASTNode): string {
        switch (node.type) {
            case NodeType.DECLARATION: return this.generateDeclaration(node as DeclarationNode);
            case NodeType.FUNCTION_DECL: return this.generateFunctionDeclaration(node as FunctionDeclNode);
            case NodeType.IF_STATEMENT: return this.generateIfStatement(node as IfStatementNode);
            case NodeType.WHILE_STATEMENT: return this.generateWhileStatement(node as WhileStatementNode);
            case NodeType.FOR_STATEMENT: return this.generateForStatement(node as ForStatementNode);
            case NodeType.RETURN_STATEMENT: return this.generateReturnStatement(node as ReturnStatementNode);
            case NodeType.EXPRESSION_STATEMENT: return this.generateExpression((node as ExpressionStatementNode).expression) + ';';
            case NodeType.BLOCK: return this.generateBlock(node as BlockNode);
            default: throw new Error(`Неизвестный тип узла: ${(node as { type: string }).type}`);
        }
    }

    private generateDeclaration(node: DeclarationNode): string {
        const indent = this.getIndent();
        if (!node.initializer) {
            // поддержка var-hoist: чистая декларация без инициализатора (только для varia → let)
            return `${indent}let ${node.name};`;
        }
        const kind = node.kind === C.KEYWORDS.CONSTANS ? 'const' : 'let';
        return `${indent}${kind} ${node.name} = ${this.generateExpression(node.initializer)};`;
    }

    private generateFunctionDeclaration(node: FunctionDeclNode): string {
        const params = node.params.join(', ');
        const body = this.generateBlock(node.body);
        return `${this.getIndent()}function ${node.name}(${params}) ${body}`;
    }

    private generateIfStatement(node: IfStatementNode): string {
        let code = `${this.getIndent()}if (${this.generateExpression(node.condition)}) `;
        code += this.generateBlock(node.thenBranch);
        if (node.elseBranch) code += ` else ${this.generateBlock(node.elseBranch)}`;
        return code;
    }

    private generateWhileStatement(node: WhileStatementNode): string {
        return `${this.getIndent()}while (${this.generateExpression(node.condition)}) ${this.generateBlock(node.body)}`;
    }

    private generateForStatement(node: ForStatementNode): string {
        let init = '';
        if (node.init) {
            if (node.init.type === NodeType.DECLARATION) init = this.generateDeclaration(node.init as DeclarationNode).slice(0, -1);
            else init = this.generateExpression(node.init);
        }
        const condition = node.condition ? this.generateExpression(node.condition) : '';
        const increment = node.increment ? this.generateExpression(node.increment) : '';
        return `${this.getIndent()}for (${init}; ${condition}; ${increment}) ${this.generateBlock(node.body)}`;
    }

    private generateReturnStatement(node: ReturnStatementNode): string {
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
                return this.generateLiteral(node as LiteralNode);

            case NodeType.IDENTIFIER:
                return node.name;

            case NodeType.BINARY_EXPR:
                return `(${this.generateExpression(node.left)} ${node.operator} ${this.generateExpression(node.right)})`;

            case NodeType.UNARY_EXPR:
                return `(${node.operator}${this.generateExpression(node.argument)})`;

            case NodeType.ASSIGNMENT_EXPR:
                return `${this.generateExpression(node.left)} = ${this.generateExpression(node.right)}`;

            case NodeType.CALL_EXPR: {
                const callNode = node as CallExprNode;
                const cargs = callNode.arguments.map((arg: ASTNode) => this.generateExpression(arg)).join(', ');
                const calleeNode = callNode.callee;
                if (calleeNode.type === NodeType.IDENTIFIER && (calleeNode as IdentifierNode).name === C.KEYWORDS.SCRIBE) {
                    return `console.log(${cargs})`;
                }
                const calleeCode = this.generateExpression(calleeNode);
                return `${calleeCode}(${cargs})`;
            }

            // Objects: crea Res( "name" : "Latona", ... )
            // Пары properties, flatten в helper.
            // Series: crea Series( 1, 2, 3 ) → [1, 2, 3]
            case NodeType.CREATE_EXPRESSION: {
                const cr = node as CreateExpressionNode;
                // Series: генерируем массив [elem1, elem2, ...]
                if (cr.className === 'Series') {
                    const elems = cr.properties.map(p => this.generateExpression(p.value)).join(', ');
                    return `[${elems}]`;
                }
                // Res: генерируем Res(key1, val1, key2, val2, ...)
                const flat: string[] = [];
                for (const p of cr.properties) {
                    flat.push(this.generateExpression(p.key));
                    flat.push(this.generateExpression(p.value));
                }
                return `Res(${flat.join(', ')})`;
            }

            // Member access: dot and computed []
            case NodeType.MEMBER_EXPR: {
                const m = node as MemberExpressionNode;
                const objCode = this.generateExpression(m.object);
                if (m.computed) {
                    return `${objCode}[${this.generateExpression(m.property)}]`;
                } else {
                    const propName = m.property.type === NodeType.IDENTIFIER ? (m.property as IdentifierNode).name : this.generateExpression(m.property);
                    return `${objCode}.${propName}`;
                }
            }

            default:
                throw new Error(`Неизвестный тип выражения: ${(node as { type: string }).type}`);
        }
    }

    private generateLiteral(node: LiteralNode): string {
        const v = node.value;
        if (v === null) return 'null';
        if (typeof v === 'string') return JSON.stringify(v); // экранирует кавычки, \\, переводы строк
        if (typeof v === 'number' && v < 0) return `(${v})`; // чтобы `a - -1` не превратилось в `a --1`
        return String(v);
    }

    // Detect if we need to emit Res helper (conditional, so old examples without objects keep old output)
    private hasCreateOrMember(node: ASTNode): boolean {
        if (!node) return false;
        switch (node.type) {
            case NodeType.CREATE_EXPRESSION:
                return true; // сам факт crea Res/Series → нужен helper
            case NodeType.MEMBER_EXPR:
                return true; // сам факт member access → нужен helper
            case NodeType.CALL_EXPR: {
                const callNode = node as CallExprNode;
                if (this.hasCreateOrMember(callNode.callee)) return true;
                for (const a of callNode.arguments) if (this.hasCreateOrMember(a)) return true;
                return false;
            }
            case NodeType.EXPRESSION_STATEMENT:
                return this.hasCreateOrMember((node as ExpressionStatementNode).expression);
            case NodeType.DECLARATION: {
                const declNode = node as DeclarationNode;
                return declNode.initializer ? this.hasCreateOrMember(declNode.initializer) : false;
            }
            case NodeType.FUNCTION_DECL:
                return this.hasCreateOrMember((node as FunctionDeclNode).body);
            case NodeType.BLOCK:
            case NodeType.PROGRAM: {
                const blockNode = node as BlockNode | ProgramNode;
                for (const b of blockNode.body) if (this.hasCreateOrMember(b)) return true;
                return false;
            }
            case NodeType.BINARY_EXPR: {
                const binNode = node as BinaryExprNode;
                return this.hasCreateOrMember(binNode.left) || this.hasCreateOrMember(binNode.right);
            }
            case NodeType.UNARY_EXPR:
                return this.hasCreateOrMember((node as UnaryExprNode).argument);
            case NodeType.ASSIGNMENT_EXPR: {
                const assignNode = node as AssignmentExprNode;
                return this.hasCreateOrMember(assignNode.left) || this.hasCreateOrMember(assignNode.right);
            }
            case NodeType.RETURN_STATEMENT:
                return this.hasCreateOrMember((node as ReturnStatementNode).argument);
            case NodeType.IF_STATEMENT: {
                const ifNode = node as IfStatementNode;
                if (this.hasCreateOrMember(ifNode.condition)) return true;
                if (this.hasCreateOrMember(ifNode.thenBranch)) return true;
                return ifNode.elseBranch ? this.hasCreateOrMember(ifNode.elseBranch) : false;
            }
            case NodeType.WHILE_STATEMENT: {
                const whileNode = node as WhileStatementNode;
                return this.hasCreateOrMember(whileNode.condition) || this.hasCreateOrMember(whileNode.body);
            }
            case NodeType.FOR_STATEMENT: {
                const forNode = node as ForStatementNode;
                if (forNode.init && this.hasCreateOrMember(forNode.init)) return true;
                if (forNode.condition && this.hasCreateOrMember(forNode.condition)) return true;
                if (forNode.increment && this.hasCreateOrMember(forNode.increment)) return true;
                return this.hasCreateOrMember(forNode.body);
            }
            default:
                return false;
        }
    }
}