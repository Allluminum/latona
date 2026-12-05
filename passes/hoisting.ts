// hoisting.ts — хоистинг в стиле var (флаг --hoist). Работает в пределах каждого блока:
//   - functio  → объявление целиком переносится в начало блока;
//   - varia    → `let name;` в начале блока, присваивание остаётся на исходном месте
//                (до присваивания значение undefined, как у var);
//   - constans → переносится целиком, если инициализатор статический (литералы, операторы,
//                crea, ссылки на функции и уже поднятые константы этого блока).
//                Иначе константа остаётся на месте: перенос изменил бы результат
//                (`varia a = 1; constans b = a + 1` дал бы NaN).
// Объявление в заголовке `pro (varia i = ...)` не переносится.
import { NodeType, type ASTNode, type ProgramNode, type DeclarationNode } from '../ast.js';
import { mapChildren } from './visit.js';
import * as C from '../constants.js';

export function applyHoisting(program: ProgramNode, hoistingEnabled: boolean): ProgramNode {
    return hoistingEnabled ? hoistNode(program) : program;
}

function hoistNode<T extends ASTNode>(node: T): T {
    const processed = mapChildren(node, hoistNode);
    if (processed.type === NodeType.PROGRAM || processed.type === NodeType.BLOCK) {
        return { ...processed, body: hoistStatementList(processed.body) };
    }
    return processed;
}

function hoistStatementList(stmts: ASTNode[]): ASTNode[] {
    const hoisted: ASTNode[] = [];
    const rest: ASTNode[] = [];
    // имена, которые к началу блока уже будут иметь значение
    const available = new Set(stmts.flatMap(s => s.type === NodeType.FUNCTION_DECL ? [s.name] : []));

    for (const stmt of stmts) {
        if (stmt.type === NodeType.FUNCTION_DECL) {
            hoisted.push(stmt);
        } else if (stmt.type === NodeType.DECLARATION && stmt.kind === C.KEYWORDS.VARIA) {
            hoisted.push({ type: NodeType.DECLARATION, kind: stmt.kind, name: stmt.name, loc: stmt.loc });
            if (stmt.initializer) rest.push(assignmentFor(stmt, stmt.initializer));
        } else if (stmt.type === NodeType.DECLARATION && stmt.initializer && isStatic(stmt.initializer, available)) {
            hoisted.push(stmt);
            available.add(stmt.name);
        } else {
            rest.push(stmt);
        }
    }
    return [...hoisted, ...rest];
}

function assignmentFor(decl: DeclarationNode, value: ASTNode): ASTNode {
    const loc = decl.loc;
    return {
        type: NodeType.EXPRESSION_STATEMENT,
        loc,
        expression: { type: NodeType.ASSIGNMENT_EXPR, operator: '=', loc, left: { type: NodeType.IDENTIFIER, name: decl.name, loc }, right: value },
    };
}

/** Можно ли вычислить выражение в начале блока, не изменив результат. */
function isStatic(node: ASTNode, available: ReadonlySet<string>): boolean {
    switch (node.type) {
        case NodeType.LITERAL:
        case NodeType.FUNCTION_EXPR: // создание функции ничего не вычисляет — тело выполнится при вызове
            return true;
        case NodeType.TEMPLATE_LITERAL:
            return node.expressions.every(e => isStatic(e, available));
        case NodeType.CONDITIONAL_EXPR:
            return isStatic(node.test, available) && isStatic(node.consequent, available) && isStatic(node.alternate, available);
        case NodeType.IDENTIFIER:
            return available.has(node.name);
        case NodeType.BINARY_EXPR:
            return isStatic(node.left, available) && isStatic(node.right, available);
        case NodeType.UNARY_EXPR:
            return isStatic(node.argument, available);
        case NodeType.MEMBER_EXPR:
            return isStatic(node.object, available) && (!node.computed || isStatic(node.property, available));
        case NodeType.CREATE_EXPRESSION:
            return node.className === 'Series'
                ? node.elements.every(e => isStatic(e, available))
                : node.properties.every(p => isStatic(p.key, available) && isStatic(p.value, available));
        default:
            // вызовы и присваивания могут зависеть от ещё не выполненного кода
            return false;
    }
}
