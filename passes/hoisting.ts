import { NodeType, type ASTNode, type ProgramNode, type BlockNode, type DeclarationNode, type FunctionDeclNode } from '../ast.js';

/**
 * Применяет хоистинг (в стиле var) к AST, если включён.
 * - varia → split: чистая `let name;` наверху блока + присваивание на историческом месте.
 * - constans → полная декларация с init наверх.
 * - functio → полная декларация функции наверх.
 * Рекурсивно обрабатывает все блоки (включая Program как список statement'ов).
 */
export function applyHoisting(program: ProgramNode, hoistingEnabled: boolean, options: { funcsFirst?: boolean } = {}): ProgramNode {
    if (!hoistingEnabled) {
        return program;
    }
    let body = hoistStatementList(program.body);
    if (options.funcsFirst) {
        // Маленькая политика "в стиле хоистинга": функции первыми
        const funcs = body.filter(s => s.type === NodeType.FUNCTION_DECL);
        const others = body.filter(s => s.type !== NodeType.FUNCTION_DECL);
        body = [...funcs, ...others];
    }
    return {
        ...program,
        body
    };
}

function hoistStatementList(stmts: ASTNode[]): ASTNode[] {
    const hoisted: ASTNode[] = [];
    const rest: ASTNode[] = [];

    for (const stmt of stmts) {
        if (stmt.type === NodeType.DECLARATION) {
            const decl = stmt as DeclarationNode;
            if (decl.kind === 'varia' || decl.kind === 'VARIA') {
                // полноценный var-hoist: чистая декларация наверх
                hoisted.push({
                    type: NodeType.DECLARATION,
                    kind: decl.kind,
                    name: decl.name,
                    loc: decl.loc,
                    // initializer отсутствует → codegen сделает "let name;"
                } as DeclarationNode);

                if (decl.initializer) {
                    // на месте оригинала — присваивание инициализатора
                    rest.push({
                        type: NodeType.EXPRESSION_STATEMENT,
                        loc: decl.loc,
                        expression: {
                            type: NodeType.ASSIGNMENT_EXPR,
                            loc: decl.loc,
                            left: { type: NodeType.IDENTIFIER, name: decl.name, loc: decl.loc },
                            right: decl.initializer
                        }
                    });
                }
            } else {
                // constans — полная декларация наверх (с init)
                hoisted.push(processNode(decl));
            }
        } else if (stmt.type === NodeType.FUNCTION_DECL) {
            hoisted.push(processNode(stmt));
        } else {
            rest.push(processNode(stmt));
        }
    }

    return [...hoisted, ...rest];
}

function processNode(node: ASTNode): ASTNode {
    switch (node.type) {
        case NodeType.BLOCK:
            return {
                ...node,
                body: hoistStatementList(node.body)
            };

        case NodeType.FUNCTION_DECL: {
            const fn = node as FunctionDeclNode;
            return {
                ...fn,
                body: processNode(fn.body) as BlockNode
            };
        }

        case NodeType.IF_STATEMENT:
            return {
                ...node,
                thenBranch: processNode(node.thenBranch) as BlockNode,
                elseBranch: node.elseBranch ? processNode(node.elseBranch) as BlockNode : null
            };

        case NodeType.WHILE_STATEMENT:
            return {
                ...node,
                body: processNode(node.body) as BlockNode
            };

        case NodeType.FOR_STATEMENT:
            return {
                ...node,
                // init (даже если Declaration) не трогаем — это часть for-header
                body: processNode(node.body) as BlockNode
            };

        // для expression/return/литералов/вызовов и т.д. — без изменений
        default:
            return node;
    }
}
