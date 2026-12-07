// ast.ts — узлы синтаксического дерева Latona.
import type { SourceLoc } from './diagnostics.js';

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
    CREATE_EXPRESSION = 'CreateExpression',
    MEMBER_EXPR = 'MemberExpression',
    BREAK_STATEMENT = 'BreakStatement',
    CONTINUE_STATEMENT = 'ContinueStatement',
    FOR_OF_STATEMENT = 'ForOfStatement',
    TRY_STATEMENT = 'TryStatement',
    THROW_STATEMENT = 'ThrowStatement',
    CONDITIONAL_EXPR = 'ConditionalExpression',
    FUNCTION_EXPR = 'FunctionExpression',
    TEMPLATE_LITERAL = 'TemplateLiteral',
    CLASS_DECL = 'ClassDeclaration',
    NEW_EXPR = 'NewExpression',
    THIS_EXPR = 'ThisExpression',
    SUPER_EXPR = 'SuperExpression',
    MATCH_STATEMENT = 'MatchStatement',
    MATCH_EXPR = 'MatchExpression'
}

/** Общие поля всех узлов. loc отсутствует только у узлов, синтезированных проходами без исходной позиции. */
interface NodeBase {
    loc?: SourceLoc;
}

/**
 * Аннотация типа (стирается при генерации JS, используется passes/typecheck.ts):
 *   Numerus, Textus, Logicum, Nihil, Quodvis, Res, Functio, имя genus — 'name';
 *   Series<T> — 'series';  Functio(A, B): R — 'function';  A | B — 'union'.
 */
export type TypeNode =
    | { kind: 'name'; name: string; loc?: SourceLoc }
    | { kind: 'series'; element: TypeNode; loc?: SourceLoc }
    | { kind: 'function'; params: TypeNode[]; returns: TypeNode | null; loc?: SourceLoc }
    | { kind: 'union'; types: TypeNode[]; loc?: SourceLoc };

/** Параметр функции, лямбды или метода; type — необязательная аннотация. */
export interface Param { name: string; type: TypeNode | null; loc?: SourceLoc; }

export interface ProgramNode extends NodeBase { type: NodeType.PROGRAM; body: ASTNode[]; }
/** kind — 'varia' | 'constans'. Без initializer — только после хоистинга (`let name;`). */
export interface DeclarationNode extends NodeBase { type: NodeType.DECLARATION; kind: string; name: string; initializer?: ASTNode; typeAnnotation?: TypeNode | null; }
export interface FunctionDeclNode extends NodeBase { type: NodeType.FUNCTION_DECL; name: string; params: Param[]; returnType: TypeNode | null; body: BlockNode; }
/** elseBranch — IfStatement для цепочки `alias si (...)`. */
export interface IfStatementNode extends NodeBase { type: NodeType.IF_STATEMENT; condition: ASTNode; thenBranch: BlockNode; elseBranch: BlockNode | IfStatementNode | null; }
export interface WhileStatementNode extends NodeBase { type: NodeType.WHILE_STATEMENT; condition: ASTNode; body: BlockNode; }
export interface ForStatementNode extends NodeBase { type: NodeType.FOR_STATEMENT; init: ASTNode | null; condition: ASTNode | null; increment: ASTNode | null; body: BlockNode; }
export interface BreakStatementNode extends NodeBase { type: NodeType.BREAK_STATEMENT; }
export interface ContinueStatementNode extends NodeBase { type: NodeType.CONTINUE_STATEMENT; }
/** pro (x ex lista) { ... } → for (let x of lista) */
export interface ForOfStatementNode extends NodeBase { type: NodeType.FOR_OF_STATEMENT; variable: string; iterable: ASTNode; body: BlockNode; }
/** conare { } cape (e) { } denique { } — нужен хотя бы один из cape / denique; param у cape необязателен. */
export interface TryStatementNode extends NodeBase {
    type: NodeType.TRY_STATEMENT;
    block: BlockNode;
    handler: { param: string | null; body: BlockNode } | null;
    finalizer: BlockNode | null;
}
export interface ThrowStatementNode extends NodeBase { type: NodeType.THROW_STATEMENT; argument: ASTNode; }
export interface ReturnStatementNode extends NodeBase { type: NodeType.RETURN_STATEMENT; argument: ASTNode; }
export interface ExpressionStatementNode extends NodeBase { type: NodeType.EXPRESSION_STATEMENT; expression: ASTNode; }
export interface BlockNode extends NodeBase { type: NodeType.BLOCK; body: ASTNode[]; }
export interface BinaryExprNode extends NodeBase { type: NodeType.BINARY_EXPR; operator: string; left: ASTNode; right: ASTNode; }
export interface UnaryExprNode extends NodeBase { type: NodeType.UNARY_EXPR; operator: string; argument: ASTNode; }
/** left — только Identifier или MemberExpression (проверяет парсер); operator — '=' или составной ('+=', ...). */
export interface AssignmentExprNode extends NodeBase { type: NodeType.ASSIGNMENT_EXPR; operator: string; left: ASTNode; right: ASTNode; }
/** test ? consequent : alternate */
export interface ConditionalExprNode extends NodeBase { type: NodeType.CONDITIONAL_EXPR; test: ASTNode; consequent: ASTNode; alternate: ASTNode; }
/**
 * Функция-выражение:
 *   functio [имя](a, b) { ... }  → arrow = false, body — блок;
 *   (a, b) => выражение | { ... } → arrow = true, body — выражение или блок.
 */
export interface FunctionExprNode extends NodeBase { type: NodeType.FUNCTION_EXPR; name: string | null; params: Param[]; returnType: TypeNode | null; body: ASTNode; arrow: boolean; }
/** callee — любое выражение: f(), o.meth(), o["meth"](), f()() */
export interface CallExprNode extends NodeBase { type: NodeType.CALL_EXPR; callee: ASTNode; arguments: ASTNode[]; }
export interface IdentifierNode extends NodeBase { type: NodeType.IDENTIFIER; name: string; }

/** Значение литерала уже типизировано: number, string, boolean (verum/falsum) или null (nihil). */
export type LiteralValue = number | string | boolean | null;
export interface LiteralNode extends NodeBase { type: NodeType.LITERAL; value: LiteralValue; }

/** "a ${x} b ${y} c" → quasis ["a ", " b ", " c"], expressions [x, y]; quasis всегда на один длиннее. */
export interface TemplateLiteralNode extends NodeBase { type: NodeType.TEMPLATE_LITERAL; quasis: string[]; expressions: ASTNode[]; }

/** Метод genus; метод с именем initium — конструктор; isStatic — communis (метод самого genus, ipse = genus). */
export interface MethodNode { name: string; params: Param[]; returnType: TypeNode | null; body: BlockNode; isStatic: boolean; loc?: SourceLoc; }
/** genus Canis ex Animal { initium(n) { ... } latra() { ... } } */
export interface ClassDeclNode extends NodeBase { type: NodeType.CLASS_DECL; name: string; superClass: IdentifierNode | null; methods: MethodNode[]; }
/** crea Canis(args) → new Canis(args) (Res и Series — отдельные узлы CreateExpression). */
export interface NewExprNode extends NodeBase { type: NodeType.NEW_EXPR; callee: IdentifierNode; arguments: ASTNode[]; }
/** ipse → this */
export interface ThisExprNode extends NodeBase { type: NodeType.THIS_EXPR; }
/** superior → super; парсер допускает только superior(...) и superior.meth */
export interface SuperExprNode extends NodeBase { type: NodeType.SUPER_EXPR; }

/** Образцы elige. */
export type PatternNode =
    | { kind: 'wildcard'; loc?: SourceLoc }                                  // _
    | { kind: 'literal'; value: LiteralValue; loc?: SourceLoc }              // 0, "a", -1, verum, nihil
    | { kind: 'binding'; name: string; loc?: SourceLoc }                     // n
    /** Res(k : p, k2) — объект; Canis(k : p) — экземпляр genus (className) с такими свойствами. */
    | { kind: 'object'; className: IdentifierNode | null; properties: Array<{ key: string; pattern: PatternNode }>; loc?: SourceLoc }
    /** Series(a, b, ...rest) — массив ровно из (или не менее, если есть rest) элементов. */
    | { kind: 'array'; elements: PatternNode[]; rest: string | null; loc?: SourceLoc }
    | { kind: 'or'; alternatives: PatternNode[]; loc?: SourceLoc };          // p1 | p2

/** Образец, под который подходит любое значение (_, имя, или альтернатива с ними). */
export function isIrrefutable(p: PatternNode): boolean {
    if (p.kind === 'wildcard' || p.kind === 'binding') return true;
    return p.kind === 'or' && p.alternatives.some(isIrrefutable);
}

export interface MatchCase { pattern: PatternNode; guard: ASTNode | null; body: ASTNode; loc?: SourceLoc; }
/**
 * elige (subject) { casus образец [si условие] => тело ... }
 * MATCH_STATEMENT — тела могут быть блоками; MATCH_EXPR — только выражения, значение — результат ветки.
 */
export interface MatchNode extends NodeBase { type: NodeType.MATCH_STATEMENT | NodeType.MATCH_EXPR; subject: ASTNode; cases: MatchCase[]; }

/** Пара `key : value` в `crea Res(...)`. Ключ `name :` (голое имя) парсится как строковый литерал. */
export interface Property { key: ASTNode; value: ASTNode; }

/** `crea Res(k : v, ...)` → объект, `crea Series(a, b, ...)` → массив. */
export type CreateExpressionNode =
    | (NodeBase & { type: NodeType.CREATE_EXPRESSION; className: 'Res'; properties: Property[] })
    | (NodeBase & { type: NodeType.CREATE_EXPRESSION; className: 'Series'; elements: ASTNode[] });

/** computed = false: `o.prop` (property — Identifier); computed = true: `o[expr]`. */
export interface MemberExpressionNode extends NodeBase { type: NodeType.MEMBER_EXPR; object: ASTNode; property: ASTNode; computed: boolean; }

export type ASTNode =
    | ProgramNode | DeclarationNode | FunctionDeclNode | IfStatementNode | WhileStatementNode
    | ForStatementNode | ReturnStatementNode | ExpressionStatementNode | BlockNode | BinaryExprNode
    | UnaryExprNode | AssignmentExprNode | CallExprNode | IdentifierNode | LiteralNode
    | CreateExpressionNode | MemberExpressionNode
    | BreakStatementNode | ContinueStatementNode | ForOfStatementNode | TryStatementNode | ThrowStatementNode
    | ConditionalExprNode | FunctionExprNode | TemplateLiteralNode
    | ClassDeclNode | NewExprNode | ThisExprNode | SuperExprNode | MatchNode;
