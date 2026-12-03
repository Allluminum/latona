import { NodeType, type ASTNode, type ProgramNode, type LiteralValue } from '../parser.js';

/**
 * Constant Folding pass.
 * Сворачивает константные выражения на этапе AST.
 * Пример: 1 + 2 * 3 → 7 , "a" + "b" → "ab" , !falsum → verum.
 * Семантика совпадает с JS (сгенерированный код использует те же операторы).
 *
 * Это демонстрация оптимизационного AST-трансформа (типичная фаза компилятора).
 * Включается флагом --opt-const-fold или в config "optimizations.constantFolding": true.
 *
 * Работает рекурсивно по выражениям. Интегрируется в pipeline в compile.ts.
 */
export function applyConstantFolding(program: ProgramNode, enabled: boolean): ProgramNode {
    if (!enabled) {
        return program;
    }
    return {
        ...program,
        body: program.body.map(stmt => foldStatement(stmt))
    };
}

function foldStatement(node: ASTNode): ASTNode {
    switch (node.type) {
        case NodeType.DECLARATION:
            return {
                ...node,
                initializer: node.initializer ? foldExpression(node.initializer) : undefined
            };
        case NodeType.FUNCTION_DECL:
            return {
                ...node,
                body: {
                    ...node.body,
                    body: node.body.body.map(foldStatement)
                }
            };
        case NodeType.IF_STATEMENT:
            return {
                ...node,
                condition: foldExpression(node.condition),
                thenBranch: { ...node.thenBranch, body: node.thenBranch.body.map(foldStatement) },
                elseBranch: node.elseBranch ? { ...node.elseBranch, body: node.elseBranch.body.map(foldStatement) } : null
            };
        case NodeType.WHILE_STATEMENT:
            return {
                ...node,
                condition: foldExpression(node.condition),
                body: { ...node.body, body: node.body.body.map(foldStatement) }
            };
        case NodeType.FOR_STATEMENT:
            return {
                ...node,
                init: node.init ? (node.init.type === NodeType.DECLARATION ? foldStatement(node.init) : foldExpression(node.init)) : null,
                condition: node.condition ? foldExpression(node.condition) : null,
                increment: node.increment ? foldExpression(node.increment) : null,
                body: { ...node.body, body: node.body.body.map(foldStatement) }
            };
        case NodeType.RETURN_STATEMENT:
            return { ...node, argument: foldExpression(node.argument) };
        case NodeType.EXPRESSION_STATEMENT:
            return { ...node, expression: foldExpression(node.expression) };
        case NodeType.BLOCK:
            return { ...node, body: node.body.map(foldStatement) };
        default:
            return node;
    }
}

function foldExpression(node: ASTNode): ASTNode {
    switch (node.type) {
        case NodeType.BINARY_EXPR: {
            const left = foldExpression(node.left);
            const right = foldExpression(node.right);
            if (left.type === NodeType.LITERAL && right.type === NodeType.LITERAL) {
                const folded = tryFoldBinary(node.operator, left.value, right.value);
                if (folded) return { type: NodeType.LITERAL, value: folded.value };
            }
            return { ...node, left, right };
        }
        case NodeType.UNARY_EXPR: {
            const argument = foldExpression(node.argument);
            if (argument.type === NodeType.LITERAL) {
                const folded = tryFoldUnary(node.operator, argument.value);
                if (folded) return { type: NodeType.LITERAL, value: folded.value };
            }
            return { ...node, argument };
        }
        case NodeType.ASSIGNMENT_EXPR:
            return { ...node, right: foldExpression(node.right) };
        case NodeType.CALL_EXPR:
            return { ...node, callee: foldExpression(node.callee), arguments: node.arguments.map(foldExpression) };
        case NodeType.CREATE_EXPRESSION:
            return {
                ...node,
                properties: node.properties.map(p => ({ key: foldExpression(p.key), value: foldExpression(p.value) }))
            };
        case NodeType.MEMBER_EXPR:
            return { ...node, object: foldExpression(node.object), property: foldExpression(node.property) };
        default:
            return node;
    }
}

/** Обёртка { value }, потому что null — допустимый результат свёртки (nihil). */
type Folded = { value: LiteralValue } | null;

function tryFoldBinary(op: string, l: LiteralValue, r: LiteralValue): Folded {
    if (typeof l === 'number' && typeof r === 'number') {
        switch (op) {
            case '+': return { value: l + r };
            case '-': return { value: l - r };
            case '*': return { value: l * r };
            case '/': return r !== 0 ? { value: l / r } : null;
            case '%': return r !== 0 ? { value: l % r } : null;
            case '<': return { value: l < r };
            case '>': return { value: l > r };
            case '<=': return { value: l <= r };
            case '>=': return { value: l >= r };
        }
    }
    if (op === '+' && (typeof l === 'string' || typeof r === 'string')) {
        return { value: String(l) + String(r) };
    }
    switch (op) {
        // codegen выдаёт нестрогие == / !=, поэтому и сворачиваем нестрого
        case '==': return { value: l == r };
        case '!=': return { value: l != r };
        // как в JS: && и || возвращают один из операндов
        case '&&': return { value: l ? r : l };
        case '||': return { value: l ? l : r };
    }
    return null;
}

function tryFoldUnary(op: string, v: LiteralValue): Folded {
    if (op === '-' && typeof v === 'number') return { value: -v };
    if (op === '!') return { value: !v };
    return null;
}
