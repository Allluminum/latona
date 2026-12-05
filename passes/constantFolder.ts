import { NodeType, type ASTNode, type ProgramNode, type LiteralValue } from '../ast.js';
import { transformUp } from './visit.js';

/**
 * Свёртка констант на AST: 1 + 2 * 3 → 7, "a" + "b" → "ab", !falsum → verum, verum ? a : b → a.
 * Семантика совпадает с JS (сгенерированный код использует те же операторы),
 * поэтому свёртка не меняет поведение программы — это проверяет tests/constantFolder.test.ts.
 */
export function applyConstantFolding(program: ProgramNode, enabled: boolean): ProgramNode {
    return enabled ? transformUp(program, foldNode) as ProgramNode : program;
}

/** Дети уже свёрнуты (transformUp идёт снизу вверх) — достаточно посмотреть на непосредственных. */
function foldNode(node: ASTNode): ASTNode {
    if (node.type === NodeType.BINARY_EXPR && node.left.type === NodeType.LITERAL && node.right.type === NodeType.LITERAL) {
        const folded = tryFoldBinary(node.operator, node.left.value, node.right.value);
        if (folded) return { type: NodeType.LITERAL, value: folded.value, loc: node.loc };
    }
    if (node.type === NodeType.UNARY_EXPR && node.argument.type === NodeType.LITERAL) {
        const folded = tryFoldUnary(node.operator, node.argument.value);
        if (folded) return { type: NodeType.LITERAL, value: folded.value, loc: node.loc };
    }
    if (node.type === NodeType.TEMPLATE_LITERAL && node.expressions.every(e => e.type === NodeType.LITERAL)) {
        // `${v}` приводит значение к строке так же, как String(v)
        const value = node.quasis.reduce((acc, q, i) => {
            const e = node.expressions[i - 1];
            return acc + (e?.type === NodeType.LITERAL ? String(e.value) : '') + q;
        });
        return { type: NodeType.LITERAL, value, loc: node.loc };
    }
    if (node.type === NodeType.CONDITIONAL_EXPR && node.test.type === NodeType.LITERAL) {
        return node.test.value ? node.consequent : node.alternate;
    }
    return node;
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
        // == / != в Latona строгие (codegen выдаёт === / !==)
        case '==': return { value: l === r };
        case '!=': return { value: l !== r };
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
