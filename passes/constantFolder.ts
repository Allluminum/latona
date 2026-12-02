import { NodeType, type ASTNode, type ProgramNode, type BinaryExprNode, type UnaryExprNode, type LiteralNode } from '../parser.js';

/**
 * Constant Folding pass.
 * Сворачивает константные выражения на этапе AST.
 * Пример: 1 + 2 * 3 → 7 , "a" + "b" → "ab" , !false → "verum" (с учетом текущей семантики литералов).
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
                init: node.init ? (node.init.type === NodeType.DECLARATION ? foldStatement(node.init) : foldExpression(node.init as any)) : null,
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
    if (node.type === NodeType.BINARY_EXPR) {
        const left = foldExpression(node.left);
        const right = foldExpression(node.right);

        if (left.type === NodeType.LITERAL && right.type === NodeType.LITERAL) {
            const folded = tryFoldBinary(node.operator, (left as LiteralNode).value, (right as LiteralNode).value);
            if (folded) {
                return { type: NodeType.LITERAL, value: folded };
            }
        }
        return { ...node, left, right };
    }

    if (node.type === NodeType.UNARY_EXPR) {
        const arg = foldExpression(node.argument);
        if (arg.type === NodeType.LITERAL) {
            const folded = tryFoldUnary(node.operator, (arg as LiteralNode).value);
            if (folded) {
                return { type: NodeType.LITERAL, value: folded };
            }
        }
        return { ...node, argument: arg };
    }

    if (node.type === NodeType.ASSIGNMENT_EXPR) {
        return {
            ...node,
            right: foldExpression(node.right)
        };
    }

    // Call args etc. can be folded recursively if needed, but for now basic.
    if (node.type === NodeType.CALL_EXPR) {
        const c = node as any;
        return {
            ...node,
            callee: foldExpression(c.callee),
            arguments: (c.arguments || []).map(foldExpression)
        };
    }

    if (node.type === NodeType.CREATE_EXPRESSION) {
        const cr = node as any;
        return {
            ...node,
            properties: (cr.properties || []).map((p: any) => ({
                key: foldExpression(p.key),
                value: foldExpression(p.value)
            }))
        };
    }

    if (node.type === NodeType.MEMBER_EXPR) {
        const m = node as any;
        return {
            ...node,
            object: foldExpression(m.object),
            property: foldExpression(m.property)
        };
    }

    return node;
}

function tryFoldBinary(op: string, leftVal: string, rightVal: string): string | null {
    const lNum = Number(leftVal);
    const rNum = Number(rightVal);
    const lIsNum = !isNaN(lNum);
    const rIsNum = !isNaN(rNum);

    // Numbers
    if (lIsNum && rIsNum) {
        switch (op) {
            case '+': return String(lNum + rNum);
            case '-': return String(lNum - rNum);
            case '*': return String(lNum * rNum);
            case '/': return rNum !== 0 ? String(lNum / rNum) : null;
            case '%': return rNum !== 0 ? String(lNum % rNum) : null;
            case '==': return lNum === rNum ? 'verum' : 'falsum';
            case '!=': return lNum !== rNum ? 'verum' : 'falsum';
            case '<': return lNum < rNum ? 'verum' : 'falsum';
            case '>': return lNum > rNum ? 'verum' : 'falsum';
            case '<=': return lNum <= rNum ? 'verum' : 'falsum';
            case '>=': return lNum >= rNum ? 'verum' : 'falsum';
        }
    }

    // String concat only for +
    if (op === '+' && !lIsNum && !rIsNum) {
        // AST literal values for strings are the raw content (without quotes in most cases here).
        // To make robust for demo, strip outer quotes if present.
        const cleanL = leftVal.replace(/^["']|["']$/g, '');
        const cleanR = rightVal.replace(/^["']|["']$/g, '');
        return cleanL + cleanR;
    }

    // Booleans via verum/falsum (current literals are strings "verum")
    if (op === '&&') {
        const lTrue = leftVal === 'verum' || (lIsNum && lNum !== 0);
        const rTrue = rightVal === 'verum' || (rIsNum && rNum !== 0);
        return (lTrue && rTrue) ? 'verum' : 'falsum';
    }
    if (op === '||') {
        const lTrue = leftVal === 'verum' || (lIsNum && lNum !== 0);
        const rTrue = rightVal === 'verum' || (rIsNum && rNum !== 0);
        return (lTrue || rTrue) ? 'verum' : 'falsum';
    }

    return null;
}

function tryFoldUnary(op: string, argVal: string): string | null {
    const num = Number(argVal);
    const isNum = !isNaN(num);

    if (op === '-' && isNum) {
        return String(-num);
    }
    if (op === '!') {
        const isTrue = argVal === 'verum' || (isNum && num !== 0);
        return isTrue ? 'falsum' : 'verum';
    }
    return null;
}
