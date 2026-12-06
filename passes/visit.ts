// visit.ts — единственное место, которое знает, какие у узла дети.
// Все проходы (свёртка констант, поиск, анализ) строятся поверх children/mapChildren,
// поэтому новый тип узла нужно описать только здесь.
import { NodeType, type ASTNode, type BlockNode, type IfStatementNode } from '../ast.js';

/** Непосредственные дочерние узлы в порядке исходника. */
export function children(node: ASTNode): ASTNode[] {
    switch (node.type) {
        case NodeType.PROGRAM:
        case NodeType.BLOCK:
            return node.body;
        case NodeType.DECLARATION:
            return node.initializer ? [node.initializer] : [];
        case NodeType.FUNCTION_DECL:
            return [node.body];
        case NodeType.IF_STATEMENT:
            return node.elseBranch ? [node.condition, node.thenBranch, node.elseBranch] : [node.condition, node.thenBranch];
        case NodeType.WHILE_STATEMENT:
            return [node.condition, node.body];
        case NodeType.FOR_STATEMENT:
            return [node.init, node.condition, node.increment, node.body].filter((n): n is ASTNode => n !== null);
        case NodeType.RETURN_STATEMENT:
            return [node.argument];
        case NodeType.EXPRESSION_STATEMENT:
            return [node.expression];
        case NodeType.BINARY_EXPR:
        case NodeType.ASSIGNMENT_EXPR:
            return [node.left, node.right];
        case NodeType.UNARY_EXPR:
            return [node.argument];
        case NodeType.CALL_EXPR:
            return [node.callee, ...node.arguments];
        case NodeType.MEMBER_EXPR:
            return [node.object, node.property];
        case NodeType.CREATE_EXPRESSION:
            return node.className === 'Series' ? node.elements : node.properties.flatMap(p => [p.key, p.value]);
        case NodeType.FOR_OF_STATEMENT:
            return [node.iterable, node.body];
        case NodeType.TRY_STATEMENT:
            return [node.block, node.handler?.body, node.finalizer].filter((n): n is BlockNode => n != null);
        case NodeType.THROW_STATEMENT:
            return [node.argument];
        case NodeType.CONDITIONAL_EXPR:
            return [node.test, node.consequent, node.alternate];
        case NodeType.FUNCTION_EXPR:
            return [node.body];
        case NodeType.TEMPLATE_LITERAL:
            return node.expressions;
        case NodeType.CLASS_DECL:
            return [...(node.superClass ? [node.superClass] : []), ...node.methods.map(m => m.body)];
        case NodeType.NEW_EXPR:
            return [node.callee, ...node.arguments];
        case NodeType.MATCH_STATEMENT:
        case NodeType.MATCH_EXPR:
            // образцы — не выражения; имена классов в них проверяет resolve
            return [node.subject, ...node.cases.flatMap(c => c.guard ? [c.guard, c.body] : [c.body])];
        case NodeType.THIS_EXPR:
        case NodeType.SUPER_EXPR:
            return [];
        case NodeType.IDENTIFIER:
        case NodeType.LITERAL:
        case NodeType.BREAK_STATEMENT:
        case NodeType.CONTINUE_STATEMENT:
            return [];
    }
}

/** Копия узла, у которой каждый ребёнок заменён на f(ребёнок). Сам узел не меняется. */
export function mapChildren<T extends ASTNode>(node: T, f: (child: ASTNode) => ASTNode): T {
    const n: ASTNode = node;
    const block = (b: BlockNode): BlockNode => expectBlock(f(b));
    switch (n.type) {
        case NodeType.PROGRAM:
        case NodeType.BLOCK:
            return { ...n, body: n.body.map(f) } as T;
        case NodeType.DECLARATION:
            return { ...n, initializer: n.initializer && f(n.initializer) } as T;
        case NodeType.FUNCTION_DECL:
            return { ...n, body: block(n.body) } as T;
        case NodeType.IF_STATEMENT:
            return { ...n, condition: f(n.condition), thenBranch: block(n.thenBranch), elseBranch: n.elseBranch && expectBlockOrIf(f(n.elseBranch)) } as T;
        case NodeType.WHILE_STATEMENT:
            return { ...n, condition: f(n.condition), body: block(n.body) } as T;
        case NodeType.FOR_STATEMENT:
            return {
                ...n,
                init: n.init && f(n.init),
                condition: n.condition && f(n.condition),
                increment: n.increment && f(n.increment),
                body: block(n.body)
            } as T;
        case NodeType.RETURN_STATEMENT:
            return { ...n, argument: f(n.argument) } as T;
        case NodeType.EXPRESSION_STATEMENT:
            return { ...n, expression: f(n.expression) } as T;
        case NodeType.BINARY_EXPR:
        case NodeType.ASSIGNMENT_EXPR:
            return { ...n, left: f(n.left), right: f(n.right) } as T;
        case NodeType.UNARY_EXPR:
            return { ...n, argument: f(n.argument) } as T;
        case NodeType.CALL_EXPR:
            return { ...n, callee: f(n.callee), arguments: n.arguments.map(f) } as T;
        case NodeType.MEMBER_EXPR:
            return { ...n, object: f(n.object), property: f(n.property) } as T;
        case NodeType.CREATE_EXPRESSION:
            return (n.className === 'Series'
                ? { ...n, elements: n.elements.map(f) }
                : { ...n, properties: n.properties.map(p => ({ key: f(p.key), value: f(p.value) })) }) as T;
        case NodeType.FOR_OF_STATEMENT:
            return { ...n, iterable: f(n.iterable), body: block(n.body) } as T;
        case NodeType.TRY_STATEMENT:
            return {
                ...n,
                block: block(n.block),
                handler: n.handler && { param: n.handler.param, body: block(n.handler.body) },
                finalizer: n.finalizer && block(n.finalizer)
            } as T;
        case NodeType.THROW_STATEMENT:
            return { ...n, argument: f(n.argument) } as T;
        case NodeType.CONDITIONAL_EXPR:
            return { ...n, test: f(n.test), consequent: f(n.consequent), alternate: f(n.alternate) } as T;
        case NodeType.FUNCTION_EXPR:
            return { ...n, body: f(n.body) } as T;
        case NodeType.TEMPLATE_LITERAL:
            return { ...n, expressions: n.expressions.map(f) } as T;
        case NodeType.CLASS_DECL:
            // superClass — ссылка на имя, не преобразуется
            return { ...n, methods: n.methods.map(m => ({ ...m, body: block(m.body) })) } as T;
        case NodeType.NEW_EXPR:
            return { ...n, arguments: n.arguments.map(f) } as T;
        case NodeType.MATCH_STATEMENT:
        case NodeType.MATCH_EXPR:
            return {
                ...n,
                subject: f(n.subject),
                cases: n.cases.map(c => ({ ...c, guard: c.guard && f(c.guard), body: f(c.body) }))
            } as T;
        case NodeType.THIS_EXPR:
        case NodeType.SUPER_EXPR:
            return node;
        case NodeType.IDENTIFIER:
        case NodeType.LITERAL:
        case NodeType.BREAK_STATEMENT:
        case NodeType.CONTINUE_STATEMENT:
            return node;
    }
}

/** Преобразование снизу вверх: сначала дети, потом сам узел. */
export function transformUp(node: ASTNode, f: (node: ASTNode) => ASTNode): ASTNode {
    return f(mapChildren(node, child => transformUp(child, f)));
}

/** Есть ли в поддереве узел, удовлетворяющий предикату. */
export function some(node: ASTNode, predicate: (node: ASTNode) => boolean): boolean {
    return predicate(node) || children(node).some(child => some(child, predicate));
}

function expectBlockOrIf(node: ASTNode): BlockNode | IfStatementNode {
    if (node.type === NodeType.IF_STATEMENT) return node;
    return expectBlock(node);
}

function expectBlock(node: ASTNode): BlockNode {
    if (node.type !== NodeType.BLOCK) throw new Error(`Внутренняя ошибка: проход заменил блок на ${node.type}`);
    return node;
}
