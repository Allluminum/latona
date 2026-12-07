// typecheck.ts — постепенная проверка типов.
//
// Аннотации необязательны: тип переменной без аннотации выводится из инициализатора,
// тип результата функции — из её reddo. Всё, о чём ничего не известно (значения из JS,
// параметры без аннотаций), имеет тип Quodvis и совместимо со всем.
//
// Проверяется: присваивания и инициализаторы, аргументы вызовов (число и типы), reddo,
// операторы (`"a" - 1`), заведомо ложные `==`, свойства объектов crea Res(...) и genus,
// перебор в pro-ex, образцы elige, которые никогда не совпадут.
// Сужение типов: в ветке `si (x != nihil)` у x нет Nihil, в `si (x est Canis)` x — Canis
// (также в dum, c ? a : b и в правой части && / ||). В elige: в ветке casus Canis(...) субъект — Canis,
// а ветка без si, целиком покрывающая часть типа (casus nihil, casus Canis(_)), убирает её у следующих веток.
//
// Запускается после resolve: имена уже проверены, здесь только типы.
import {
    NodeType, isIrrefutable, type ASTNode, type BlockNode, type ClassDeclNode, type FunctionDeclNode, type MatchNode,
    type MemberExpressionNode, type Param, type PatternNode, type ProgramNode, type TypeNode
} from '../ast.js';
import type { Diagnostic, SourceLoc } from '../diagnostics.js';
import { children } from './visit.js';
import { builtinMethod, mathMember, methodValueType, type BuiltinMethod } from './builtins.js';
import * as C from '../constants.js';
import {
    ANY, ANY_FN, BOOL, NULL, NUM, OBJECT, STR, assignable, findMember, findStatic, isSubclass, instance, methodType, overlaps, series,
    typeToString, union, widenForVariable, type ClassInfo, type Type
} from './types.js';

type VarKind = 'varia' | 'constans' | 'functio' | 'param' | 'genus';

interface VarInfo {
    kind: VarKind;
    type: () => Type;
    /** Для varia/constans — тип становится известен, когда проверка дойдёт до объявления. */
    setType?: (t: Type) => void;
    /** Для functio — проверить тело (если ещё не проверено). */
    finish?: () => void;
    /** Объявленный тип, если type() сужен условием: присваивать можно всё, что подходит под объявленный. */
    declared?: () => Type;
}

/** Уточнённые типы переменных, когда условие истинно / ложно. */
interface Narrowing {
    whenTrue: Map<string, Type>;
    whenFalse: Map<string, Type>;
}

class Scope {
    private readonly vars = new Map<string, VarInfo>();
    constructor(private readonly parent: Scope | null) {}
    lookup(name: string): VarInfo | undefined {
        return this.vars.get(name) ?? this.parent?.lookup(name);
    }
    set(name: string, info: VarInfo): void {
        this.vars.set(name, info);
    }
}

/** Контекст текущей функции. */
interface FunctionContext {
    declaredReturn: Type | null;
    returns: Type[];
    thisType: Type | null;
    cls: ClassInfo | null;
}

const TYPE_NAMES: ReadonlyMap<string, Type> = new Map([
    [C.TYPE_NUMERUS, NUM],
    [C.TYPE_TEXTUS, STR],
    [C.TYPE_LOGICUM, BOOL],
    [C.TYPE_NIHIL, NULL],
    [C.TYPE_QUODVIS, ANY],
    [C.CLASS_RES, OBJECT],
    [C.TYPE_FUNCTIO, ANY_FN],
    [C.CLASS_SERIES, series(ANY)],
]);

/** Значения, которые можно вычитать, умножать и сравнивать как числа. */
const isNumeric = (t: Type) => t.k === 'num' || t.k === 'any';
const isTextual = (t: Type) => t.k === 'str' || t.k === 'any';
const isPrimitive = (t: Type) => t.k === 'num' || t.k === 'str' || t.k === 'bool' || t.k === 'null';

export function typecheck(program: ProgramNode): Diagnostic[] {
    const checker = new Checker();
    checker.statements(program.body, new Scope(null));
    return checker.diagnostics.sort((a, b) => (a.loc?.line ?? 0) - (b.loc?.line ?? 0) || (a.loc?.col ?? 0) - (b.loc?.col ?? 0));
}

class Checker {
    readonly diagnostics: Diagnostic[] = [];
    private readonly contexts: FunctionContext[] = [];

    private report(message: string, loc: SourceLoc | undefined): void {
        this.diagnostics.push({ message, loc });
    }

    private get context(): FunctionContext | undefined {
        return this.contexts[this.contexts.length - 1];
    }

    // ---------- аннотации ----------

    private resolveType(node: TypeNode, scope: Scope): Type {
        switch (node.kind) {
            case 'name': {
                const builtin = TYPE_NAMES.get(node.name);
                if (builtin) return builtin;
                const v = scope.lookup(node.name);
                const t = v?.kind === 'genus' ? v.type() : undefined;
                if (t?.k === 'class') return instance(t.cls);
                this.report(`Неизвестный тип '${node.name}'`, node.loc);
                return ANY;
            }
            case 'series':
                return series(this.resolveType(node.element, scope));
            case 'function':
                return { k: 'fn', params: node.params.map(p => this.resolveType(p, scope)), returns: node.returns ? this.resolveType(node.returns, scope) : ANY };
            case 'union':
                return union(node.types.map(t => this.resolveType(t, scope)));
        }
    }

    private paramTypes(params: Param[], scope: Scope, expected?: readonly Type[] | null): Type[] {
        return params.map((p, i) => p.type ? this.resolveType(p.type, scope) : expected?.[i] ?? ANY);
    }

    // ---------- инструкции ----------

    /**
     * Блок: сначала регистрируются genus (их имена нужны в аннотациях), функции (их можно вызвать
     * до объявления) и переменные; потом инструкции проверяются по порядку.
     */
    statements(body: ASTNode[], scope: Scope): void {
        const classes = body.filter((s): s is ClassDeclNode => s.type === NodeType.CLASS_DECL);
        const infos = classes.map(node => this.declareClass(node, scope));
        classes.forEach((node, i) => this.fillClass(node, infos[i], scope));
        for (const stmt of body) {
            if (stmt.type === NodeType.FUNCTION_DECL) this.declareFunction(stmt, scope);
            if (stmt.type === NodeType.DECLARATION) this.declareVariable(stmt.name, stmt.kind === C.KEYWORDS.CONSTANS ? 'constans' : 'varia', scope);
        }
        for (const stmt of body) this.statement(stmt, scope);
    }

    private declareVariable(name: string, kind: VarKind, scope: Scope): void {
        // до объявления (из функции, вызванной раньше) тип неизвестен
        let type: Type = ANY;
        scope.set(name, { kind, type: () => type, setType: t => { type = t; } });
    }

    private statement(node: ASTNode, scope: Scope): void {
        switch (node.type) {
            case NodeType.DECLARATION: {
                const annotation = node.typeAnnotation ? this.resolveType(node.typeAnnotation, scope) : null;
                const valueType = node.initializer ? this.expr(node.initializer, scope, annotation ?? undefined) : ANY;
                if (annotation && !assignable(valueType, annotation)) {
                    this.report(`'${node.name}' объявлена как ${typeToString(annotation)}, а значение — ${typeToString(valueType)}`, node.initializer ? startOf(node.initializer) : node.loc);
                }
                let v = scope.lookup(node.name);
                if (!v?.setType) {
                    // объявление в заголовке pro (...) не проходит через statements()
                    this.declareVariable(node.name, node.kind === C.KEYWORDS.CONSTANS ? 'constans' : 'varia', scope);
                    v = scope.lookup(node.name);
                }
                const inferred = node.kind === C.KEYWORDS.CONSTANS ? valueType : widenForVariable(valueType);
                v?.setType?.(annotation ?? inferred);
                return;
            }
            case NodeType.FUNCTION_DECL:
                scope.lookup(node.name)?.finish?.();
                return;
            case NodeType.CLASS_DECL: {
                const t = scope.lookup(node.name)?.type();
                if (t?.k === 'class') this.checkClassBodies(t.cls);
                return;
            }
            case NodeType.IF_STATEMENT: {
                this.expr(node.condition, scope);
                const n = this.narrow(node.condition, scope);
                this.block(node.thenBranch, this.narrowed(scope, n.whenTrue));
                if (node.elseBranch) this.statement(node.elseBranch, this.narrowed(scope, n.whenFalse));
                return;
            }
            case NodeType.WHILE_STATEMENT:
                this.expr(node.condition, scope);
                this.block(node.body, this.narrowed(scope, this.narrow(node.condition, scope).whenTrue));
                return;
            case NodeType.FOR_STATEMENT: {
                const forScope = new Scope(scope);
                if (node.init) this.statement(node.init, forScope);
                if (node.condition) this.expr(node.condition, forScope);
                if (node.increment) this.expr(node.increment, forScope);
                this.block(node.body, forScope);
                return;
            }
            case NodeType.FOR_OF_STATEMENT: {
                const element = this.elementOf(this.expr(node.iterable, scope), node.iterable.loc);
                const forScope = new Scope(scope);
                forScope.set(node.variable, { kind: 'varia', type: () => element });
                this.block(node.body, forScope);
                return;
            }
            case NodeType.RETURN_STATEMENT: {
                const ctx = this.context;
                const t = this.expr(node.argument, scope, ctx?.declaredReturn ?? undefined);
                if (!ctx) return;
                if (ctx.declaredReturn && !assignable(t, ctx.declaredReturn)) {
                    this.report(`reddo: функция должна вернуть ${typeToString(ctx.declaredReturn)}, а возвращает ${typeToString(t)}`, startOf(node.argument));
                }
                ctx.returns.push(t);
                return;
            }
            case NodeType.THROW_STATEMENT:
                this.expr(node.argument, scope);
                return;
            case NodeType.TRY_STATEMENT:
                this.block(node.block, scope);
                if (node.handler) {
                    const catchScope = new Scope(scope);
                    if (node.handler.param) catchScope.set(node.handler.param, { kind: 'param', type: () => ANY });
                    this.block(node.handler.body, catchScope);
                }
                if (node.finalizer) this.block(node.finalizer, scope);
                return;
            case NodeType.BLOCK:
                this.block(node, scope);
                return;
            case NodeType.BREAK_STATEMENT:
            case NodeType.CONTINUE_STATEMENT:
                return;
            case NodeType.MATCH_STATEMENT:
                this.match(node, scope);
                return;
            case NodeType.EXPRESSION_STATEMENT:
                this.expr(node.expression, scope);
                return;
            default:
                // голое выражение в заголовке pro (...)
                this.expr(node, scope);
        }
    }

    private block(node: BlockNode, scope: Scope): void {
        this.statements(node.body, new Scope(scope));
    }

    // ---------- сужение типов ----------

    private narrow(cond: ASTNode, scope: Scope): Narrowing {
        const result: Narrowing = { whenTrue: new Map(), whenFalse: new Map() };
        if (cond.type === NodeType.UNARY_EXPR && cond.operator === '!') {
            const inner = this.narrow(cond.argument, scope);
            return { whenTrue: inner.whenFalse, whenFalse: inner.whenTrue };
        }
        if (cond.type !== NodeType.BINARY_EXPR) return result;
        const { operator, left, right } = cond;
        if (operator === '&&') {
            const l = this.narrow(left, scope);
            const r = this.narrow(right, this.narrowed(scope, l.whenTrue));
            return { whenTrue: new Map([...l.whenTrue, ...r.whenTrue]), whenFalse: new Map() };
        }
        if (operator === '||') {
            const l = this.narrow(left, scope);
            const r = this.narrow(right, this.narrowed(scope, l.whenFalse));
            return { whenTrue: new Map(), whenFalse: new Map([...l.whenFalse, ...r.whenFalse]) };
        }
        if (operator === '==' || operator === '!=') {
            const isNull = (n: ASTNode) => n.type === NodeType.LITERAL && n.value === null;
            const variable = isNull(right) ? left : isNull(left) ? right : null;
            if (variable?.type !== NodeType.IDENTIFIER) return result;
            const t = scope.lookup(variable.name)?.type();
            if (!t) return result;
            const [eq, ne] = [NULL, withoutNull(t)];
            result.whenTrue.set(variable.name, operator === '==' ? eq : ne);
            result.whenFalse.set(variable.name, operator === '==' ? ne : eq);
            return result;
        }
        if (operator === C.KEYWORDS.EST && left.type === NodeType.IDENTIFIER) {
            const cls = this.expr(right, scope);
            if (cls.k === 'class') result.whenTrue.set(left.name, instance(cls.cls));
        }
        return result;
    }

    /** Область, где у переменных из map уточнённые типы. */
    private narrowed(scope: Scope, map: Map<string, Type>): Scope {
        if (map.size === 0) return scope;
        const inner = new Scope(scope);
        for (const [name, t] of map) {
            const original = scope.lookup(name);
            if (!original) continue;
            inner.set(name, { kind: original.kind, type: () => t, declared: original.declared ?? original.type });
        }
        return inner;
    }

    private elementOf(t: Type, loc: SourceLoc | undefined): Type {
        if (t.k === 'series') return t.element;
        if (t.k === 'str') return STR;
        if (t.k !== 'any') this.report(`pro (x ex ...) перебирает Series или Textus, а не ${typeToString(t)}`, loc);
        return ANY;
    }

    // ---------- функции ----------

    /** Функция регистрируется сразу (её можно вызвать до объявления), тело проверяется один раз — при первом вызове или на своём месте. */
    private declareFunction(node: FunctionDeclNode, scope: Scope): void {
        const params = this.paramTypes(node.params, scope);
        const declared = node.returnType ? this.resolveType(node.returnType, scope) : null;
        const lazy = this.lazyBody(node.name, node.params, params, declared, node.body, scope, null, node.loc);
        scope.set(node.name, { kind: 'functio', type: () => ({ k: 'fn', params, returns: lazy.returns() }), finish: lazy.finish });
    }

    /**
     * Ленивая проверка тела: тип результата без аннотации выводится по reddo.
     * Рекурсивный вызов во время проверки видит Quodvis.
     */
    private lazyBody(name: string, paramNodes: Param[], params: Type[], declared: Type | null, body: ASTNode,
                     scope: Scope, cls: ClassInfo | null, loc: SourceLoc | undefined, isStatic = false): { returns: () => Type; finish: () => void } {
        let state: 'pending' | 'checking' | 'done' = 'pending';
        let inferred: Type = ANY;
        const finish = () => {
            if (state !== 'pending') return;
            state = 'checking';
            // в communis-методе ipse — сам genus
            const thisType: Type | null = cls ? (isStatic ? { k: 'class', cls } : instance(cls)) : null;
            inferred = this.checkFunction(name, paramNodes, params, declared, body, scope, thisType, cls, loc);
            state = 'done';
        };
        const returns = () => {
            if (declared) return declared;
            finish();
            return state === 'done' ? inferred : ANY;
        };
        return { returns, finish };
    }

    /** Проверяет тело функции, возвращает тип результата (аннотация или вывод по reddo). */
    private checkFunction(name: string | null, paramNodes: Param[], params: Type[], declared: Type | null, body: ASTNode,
                          scope: Scope, thisType: Type | null, cls: ClassInfo | null, loc: SourceLoc | undefined): Type {
        const fnScope = new Scope(scope);
        paramNodes.forEach((p, i) => fnScope.set(p.name, { kind: 'param', type: () => params[i] }));
        const ctx: FunctionContext = { declaredReturn: declared, returns: [], thisType, cls };
        this.contexts.push(ctx);
        if (body.type === NodeType.BLOCK) {
            this.statements(body.body, fnScope);
        } else {
            const t = this.expr(body, fnScope, declared ?? undefined);
            ctx.returns.push(t);
        }
        this.contexts.pop();
        if (declared) {
            const mustReturn = declared.k !== 'any' && declared.k !== 'null' && !(declared.k === 'union' && declared.types.some(t => t.k === 'null'));
            if (body.type === NodeType.BLOCK && ctx.returns.length === 0 && mustReturn) {
                this.report(`${name ? `Функция '${name}'` : 'Функция'} должна вернуть ${typeToString(declared)}, но в ней нет reddo`, loc);
            }
            return declared;
        }
        return ctx.returns.length > 0 ? union(ctx.returns) : NULL;
    }

    // ---------- genus ----------

    private declareClass(node: ClassDeclNode, scope: Scope): ClassInfo {
        const cls: ClassInfo = { name: node.name, parent: null, fields: new Map(), methods: new Map(), statics: new Map(), constructorParams: null };
        const t: Type = { k: 'class', cls };
        scope.set(node.name, { kind: 'genus', type: () => t });
        return cls;
    }

    /** Родитель, поля (всё, что присваивается через ipse.x), сигнатуры методов. */
    private fillClass(node: ClassDeclNode, cls: ClassInfo, scope: Scope): void {
        if (node.superClass) {
            const parent = scope.lookup(node.superClass.name)?.type();
            if (parent?.k === 'class') cls.parent = parent.cls;
        }
        for (const method of node.methods) if (!method.isStatic) collectFields(method.body, cls.fields);
        for (const method of node.methods) {
            const params = this.paramTypes(method.params, scope);
            const declared = method.returnType ? this.resolveType(method.returnType, scope) : null;
            const lazy = this.lazyBody(`${node.name}.${method.name}`, method.params, params, declared, method.body, scope, cls, method.loc, method.isStatic);
            if (method.isStatic) {
                cls.statics.set(method.name, { params, returns: lazy.returns, finish: lazy.finish });
            } else if (method.name === C.CONSTRUCTOR_NAME) {
                cls.constructorParams = params;
                cls.checkConstructor = lazy.finish;
            } else {
                cls.methods.set(method.name, { params, returns: lazy.returns, finish: lazy.finish });
            }
        }
    }

    /** initium первым: там обычно задаются поля и их типы. */
    private checkClassBodies(cls: ClassInfo): void {
        cls.checkConstructor?.();
        for (const m of cls.methods.values()) m.finish?.();
        for (const m of cls.statics.values()) m.finish?.();
    }

    private constructorParams(cls: ClassInfo): Type[] {
        for (let c: ClassInfo | null = cls; c; c = c.parent) if (c.constructorParams) return c.constructorParams;
        return [];
    }

    // ---------- выражения ----------

    /** expected — ожидаемый тип (для лямбд: типы параметров берутся из него). */
    private expr(node: ASTNode, scope: Scope, expected?: Type): Type {
        switch (node.type) {
            case NodeType.LITERAL:
                return node.value === null ? NULL : typeof node.value === 'number' ? NUM : typeof node.value === 'string' ? STR : BOOL;
            case NodeType.TEMPLATE_LITERAL:
                for (const e of node.expressions) this.expr(e, scope);
                return STR;
            case NodeType.IDENTIFIER:
                if (node.name === C.KEYWORDS.SCRIBE) return { k: 'fn', params: null, returns: NULL };
                return scope.lookup(node.name)?.type() ?? ANY; // имена из JS (Math, JSON, ...) — Quodvis
            case NodeType.BINARY_EXPR: {
                const left = this.expr(node.left, scope);
                // a && b: b вычисляется, только если a истинно (и наоборот для ||)
                let rightScope = scope;
                if (node.operator === '&&') rightScope = this.narrowed(scope, this.narrow(node.left, scope).whenTrue);
                if (node.operator === '||') rightScope = this.narrowed(scope, this.narrow(node.left, scope).whenFalse);
                return this.binary(node.operator, left, this.expr(node.right, rightScope), node.loc);
            }
            case NodeType.UNARY_EXPR: {
                const t = this.expr(node.argument, scope);
                if (node.operator === '!') return BOOL;
                if (!isNumeric(t)) this.report(`Унарный минус ожидает Numerus, а не ${typeToString(t)}`, node.loc);
                return NUM;
            }
            case NodeType.ASSIGNMENT_EXPR:
                return this.assignment(node.operator, node.left, node.right, scope, node.loc);
            case NodeType.CONDITIONAL_EXPR: {
                this.expr(node.test, scope);
                const n = this.narrow(node.test, scope);
                return union([
                    this.expr(node.consequent, this.narrowed(scope, n.whenTrue), expected),
                    this.expr(node.alternate, this.narrowed(scope, n.whenFalse), expected),
                ]);
            }
            case NodeType.CALL_EXPR:
                return this.call(node.callee, node.arguments, scope, node.loc);
            case NodeType.MEMBER_EXPR:
                return this.member(node, scope);
            case NodeType.CREATE_EXPRESSION: {
                if (node.className === 'Series') {
                    const elementExpected = expected?.k === 'series' ? expected.element : undefined;
                    const elements = node.elements.map(e => this.expr(e, scope, elementExpected));
                    return series(elements.length > 0 ? union(elements) : ANY);
                }
                const fields = new Map<string, Type>();
                let known = true;
                for (const { key, value } of node.properties) {
                    const t = this.expr(value, scope);
                    if (key.type === NodeType.LITERAL && (typeof key.value === 'string' || typeof key.value === 'number')) fields.set(String(key.value), t);
                    else { this.expr(key, scope); known = false; }
                }
                // пустой crea Res() заполняют потом — его форма неизвестна
                return known && fields.size > 0 ? { k: 'record', fields } : OBJECT;
            }
            case NodeType.NEW_EXPR: {
                const t = this.expr(node.callee, scope);
                if (t.k === 'class') {
                    this.checkArguments(this.constructorParams(t.cls), node.arguments, scope, `crea ${t.cls.name}`, node.loc);
                    return instance(t.cls);
                }
                for (const a of node.arguments) this.expr(a, scope);
                if (t.k !== 'any') this.report(`crea ожидает genus, а '${node.callee.name}' имеет тип ${typeToString(t)}`, node.callee.loc);
                return ANY;
            }
            case NodeType.THIS_EXPR:
                return this.context?.thisType ?? ANY;
            case NodeType.SUPER_EXPR:
                return ANY;
            case NodeType.FUNCTION_EXPR: {
                const expectedFn = expected?.k === 'fn' ? expected : null;
                const params = this.paramTypes(node.params, scope, expectedFn?.params);
                const declared = node.returnType ? this.resolveType(node.returnType, scope) : null;
                let outer = scope;
                if (node.name) {
                    // имя functio-выражения видно внутри (для рекурсии); результат рекурсивного вызова — Quodvis
                    outer = new Scope(scope);
                    const selfType: Type = { k: 'fn', params, returns: declared ?? ANY };
                    outer.set(node.name, { kind: 'functio', type: () => selfType });
                }
                const ctx = this.context;
                const thisType = node.arrow ? ctx?.thisType ?? null : null;
                const cls = node.arrow ? ctx?.cls ?? null : null;
                const returns = this.checkFunction(node.name, node.params, params, declared, node.body, outer, thisType, cls, node.loc);
                return { k: 'fn', params, returns };
            }
            case NodeType.MATCH_EXPR:
                return this.match(node, scope);
            default:
                for (const child of children(node)) this.expr(child, scope);
                return ANY;
        }
    }

    private binary(op: string, l: Type, r: Type, loc: SourceLoc | undefined): Type {
        const show = (t: Type) => typeToString(t);
        switch (op) {
            case '+': {
                if (l.k === 'str' || r.k === 'str') return STR;
                // каждая часть — число, строка или Quodvis: в JS это сложение или склейка
                const plusable = (t: Type) => members(t).every(m => m.k === 'num' || m.k === 'str' || m.k === 'any');
                if (!plusable(l) || !plusable(r)) {
                    this.report(`Оператор '+' складывает числа или склеивает строки, а не ${show(l)} и ${show(r)}`, loc);
                    return ANY;
                }
                if (l.k === 'num' && r.k === 'num') return NUM;
                return l.k === 'any' || r.k === 'any' ? ANY : union([NUM, STR]);
            }
            case '-': case '*': case '/': case '%':
                if (!isNumeric(l)) this.report(`Оператор '${op}' ожидает Numerus, а слева ${show(l)}`, loc);
                else if (!isNumeric(r)) this.report(`Оператор '${op}' ожидает Numerus, а справа ${show(r)}`, loc);
                return NUM;
            case '<': case '>': case '<=': case '>=':
                if (!(isNumeric(l) && isNumeric(r)) && !(isTextual(l) && isTextual(r))) {
                    this.report(`Сравнение '${op}' возможно для двух Numerus или двух Textus, а не ${show(l)} и ${show(r)}`, loc);
                }
                return BOOL;
            case '==': case '!=':
                if (!overlaps(l, r)) this.report(`Сравнение ${show(l)} и ${show(r)} всегда ${op === '==' ? 'ложно' : 'истинно'}: == в Latona строгое`, loc);
                return BOOL;
            case C.KEYWORDS.EST:
                if (r.k !== 'class' && r.k !== 'any') this.report(`Справа от est должен быть genus, а не ${show(r)}`, loc);
                return BOOL;
            case '&&': case '||':
                return union([l, r]);
            default:
                return ANY;
        }
    }

    private assignment(operator: string, target: ASTNode, value: ASTNode, scope: Scope, loc: SourceLoc | undefined): Type {
        const ctx = this.context;
        // ipse.x = ... в методе: первое присваивание задаёт тип поля
        if (target.type === NodeType.MEMBER_EXPR && !target.computed && target.object.type === NodeType.THIS_EXPR && ctx?.cls
            && ctx.thisType?.k === 'instance' && target.property.type === NodeType.IDENTIFIER) {
            const name = target.property.name;
            const member = findMember(ctx.cls, name);
            if (member && 'field' in member && member.field === undefined) {
                const t = this.expr(value, scope);
                const result = operator === '=' ? t : this.binary(operator.slice(0, -1), ANY, t, loc);
                setFieldType(ctx.cls, name, widenForVariable(result));
                return result;
            }
        }
        const variable = target.type === NodeType.IDENTIFIER ? scope.lookup(target.name) : undefined;
        const targetType = target.type === NodeType.IDENTIFIER
            ? (variable?.declared ?? variable?.type)?.() ?? ANY
            : this.member(target as MemberExpressionNode, scope, true);
        const valueType = this.expr(value, scope, targetType);
        const result = operator === '=' ? valueType : this.binary(operator.slice(0, -1), targetType, valueType, loc);
        if (!assignable(result, targetType)) {
            const what = target.type === NodeType.IDENTIFIER ? `переменной '${target.name}'` : 'свойству';
            this.report(`Нельзя присвоить ${typeToString(result)} ${what} типа ${typeToString(targetType)}`, startOf(value) ?? loc);
        }
        return result;
    }

    private call(callee: ASTNode, args: ASTNode[], scope: Scope, loc: SourceLoc | undefined): Type {
        if (callee.type === NodeType.SUPER_EXPR) {
            const parent = this.context?.cls?.parent;
            if (parent) this.checkArguments(this.constructorParams(parent), args, scope, `superior (initium ${parent.name})`, loc);
            else for (const a of args) this.expr(a, scope);
            return NULL;
        }
        // obj.metodus(...): методы Series/Textus/Numerus и Math описаны в builtins.ts
        let t: Type | undefined;
        if (callee.type === NodeType.MEMBER_EXPR && !callee.computed && callee.property.type === NodeType.IDENTIFIER
            && callee.object.type !== NodeType.SUPER_EXPR) {
            const name = callee.property.name;
            const loaded = new Map<number, Type>();
            let spec: BuiltinMethod | null = null;
            if (this.isGlobalMath(callee.object, scope)) {
                const m = mathMember(name);
                if (m && 'method' in m) spec = m.method;
                t = m && 'value' in m ? m.value : ANY;
            } else {
                const objectType = this.expr(callee.object, scope);
                const peek = (i: number): Type | undefined => {
                    if (i >= args.length) return undefined;
                    if (!loaded.has(i)) loaded.set(i, this.expr(args[i], scope));
                    return loaded.get(i);
                };
                spec = builtinMethod(objectType, name, peek);
                if (!spec) t = this.memberOf(objectType, name, null, callee.property.loc ?? callee.loc);
            }
            if (spec) {
                const result = spec.returns(this.checkArguments(spec.params, args, scope, `'${name}'`, loc, spec, loaded));
                // l.filter(x => x != nihil) — элемент сужается условием, как в si
                if (name === 'filter' && result.k === 'series' && args[0]) return series(this.filterNarrowing(args[0], result.element, scope));
                return result;
            }
        }
        t ??= this.expr(callee, scope);
        const name = callee.type === NodeType.IDENTIFIER ? callee.name
            : callee.type === NodeType.MEMBER_EXPR && !callee.computed && callee.property.type === NodeType.IDENTIFIER ? callee.property.name
            : null;
        if (t.k === 'fn') {
            if (t.params === null) for (const a of args) this.expr(a, scope);
            else this.checkArguments(t.params, args, scope, name ? `'${name}'` : 'функции', loc);
            return t.returns;
        }
        for (const a of args) this.expr(a, scope);
        if (t.k === 'class') this.report(`genus ${t.cls.name} создаётся через crea ${t.cls.name}(...), а не вызовом`, loc);
        else if (t.k !== 'any' && t.k !== 'union') this.report(`Значение типа ${typeToString(t)} нельзя вызвать`, loc);
        return ANY;
    }

    /**
     * Проверяет число и типы аргументов, возвращает их типы.
     * arity — необязательные (min) и повторяющиеся (rest) параметры встроенных методов;
     * loaded — аргументы, тип которых уже вычислен (их не проверять повторно ради диагностик).
     */
    private checkArguments(params: readonly Type[], args: ASTNode[], scope: Scope, what: string, loc: SourceLoc | undefined,
                           arity: { min?: number; rest?: Type } = {}, loaded: ReadonlyMap<number, Type> = new Map()): Type[] {
        const min = arity.min ?? params.length;
        const tooFew = args.length < min;
        const tooMany = !arity.rest && args.length > params.length;
        if (tooFew || tooMany) {
            const expected = arity.rest ? `не меньше ${min}` : min === params.length ? `${min}` : `от ${min} до ${params.length}`;
            this.report(`Неверное число аргументов для ${what}: ожидается ${expected}, передано ${args.length}`, loc);
        }
        return args.map((arg, i) => {
            const expected = params[i] ?? arity.rest;
            const t = loaded.get(i) ?? this.expr(arg, scope, expected);
            if (expected && !assignable(t, expected)) {
                this.report(`Аргумент ${i + 1} для ${what}: ожидается ${typeToString(expected)}, а передан ${typeToString(t)}`, startOf(arg) ?? loc);
            }
            return t;
        });
    }

    /** Тип элемента, прошедшего filter: лямбда-условие по своему параметру сужает его, иначе — без изменений. */
    private filterNarrowing(arg: ASTNode, element: Type, scope: Scope): Type {
        if (arg.type !== NodeType.FUNCTION_EXPR || arg.body.type === NodeType.BLOCK || arg.params.length === 0) return element;
        const param = arg.params[0].name;
        const inner = new Scope(scope);
        inner.set(param, { kind: 'param', type: () => element });
        return this.narrow(arg.body, inner).whenTrue.get(param) ?? element;
    }

    /** Math из JS, если программа не объявила своё имя Math. */
    private isGlobalMath(node: ASTNode, scope: Scope): boolean {
        return node.type === NodeType.IDENTIFIER && node.name === 'Math' && !scope.lookup('Math');
    }

    /** Тип obj.prop / obj[key]; forWrite — это цель присваивания (методу присвоить нельзя). */
    private member(node: MemberExpressionNode, scope: Scope, forWrite = false): Type {
        const name = !node.computed && node.property.type === NodeType.IDENTIFIER ? node.property.name
            : node.property.type === NodeType.LITERAL && typeof node.property.value === 'string' ? node.property.value
            : null;
        if (node.object.type === NodeType.SUPER_EXPR) {
            const parent = this.context?.cls?.parent;
            const m = parent && name ? findMember(parent, name) : null;
            // superior.m() в communis-методе — статический метод родителя
            if (this.context?.thisType?.k === 'class') {
                const sm = parent && name ? findStatic(parent, name) : null;
                if (sm) return methodType(sm);
                if (parent && name) this.report(`У ${parent.name} нет метода communis '${name}'`, node.property.loc ?? node.loc);
                return ANY;
            }
            if (m && 'method' in m) return methodType(m.method);
            if (parent && name) this.report(`У ${parent.name} нет метода '${name}'`, node.property.loc ?? node.loc);
            return ANY;
        }
        if (this.isGlobalMath(node.object, scope) && name !== null && !node.computed) {
            const m = mathMember(name);
            return m ? ('value' in m ? m.value : methodValueType(m.method)) : ANY;
        }
        const objectType = this.expr(node.object, scope);
        const indexType = node.computed ? this.expr(node.property, scope) : null;
        return this.memberOf(objectType, name, indexType, node.property.loc ?? node.loc, forWrite);
    }

    private memberOf(t: Type, name: string | null, indexType: Type | null, loc: SourceLoc | undefined, forWrite = false): Type {
        switch (t.k) {
            case 'null':
                this.report(`У nihil нет свойств${name ? ` (обращение к '${name}')` : ''}`, loc);
                return ANY;
            case 'series':
                if (indexType) {
                    if (!isNumeric(indexType)) this.report(`Индекс Series должен быть Numerus, а не ${typeToString(indexType)}`, loc);
                    return t.element;
                }
                return name === 'length' ? NUM : this.builtinValue(t, name);
            case 'str':
                if (indexType) return isNumeric(indexType) ? STR : ANY;
                return name === 'length' ? NUM : this.builtinValue(t, name);
            case 'num':
                return this.builtinValue(t, name);
            case 'record':
                if (name === null) return ANY;
                if (t.fields.has(name)) return t.fields.get(name) as Type;
                this.report(`У объекта ${typeToString(t)} нет свойства '${name}'`, loc);
                return ANY;
            case 'class': {
                // A.creo() — communis-метод; name и prototype — свойства любого класса JS
                if (name === null || name === 'name' || name === 'prototype') return name === 'name' ? STR : ANY;
                const sm = findStatic(t.cls, name);
                if (sm) {
                    if (forWrite) this.report(`Нельзя присвоить значение методу '${name}'`, loc);
                    return methodType(sm);
                }
                this.report(`У genus ${t.cls.name} нет метода communis '${name}'`, loc);
                return ANY;
            }
            case 'union': {
                // каждая часть объединения должна иметь свойство; nihil — частый случай, отдельная подсказка
                if (t.types.some(m => m.k === 'null')) {
                    this.report(`Значение может быть nihil (тип ${typeToString(t)}): проверь != nihil перед обращением${name ? ` к '${name}'` : ''}`, loc);
                    return ANY;
                }
                // форма genus объявлена — нет свойства у варианта-genus значит ошибка; Res разной формы
                // в одном Series — обычный код без аннотаций, там отсутствующее поле — Quodvis (в JS undefined)
                const lacking = name === null ? [] : t.types.filter(m => !hasMember(m, name));
                const strict = lacking.filter(m => m.k === 'instance' || m.k === 'class');
                if (strict.length > 0) {
                    this.report(`Не у всех вариантов ${typeToString(t)} есть свойство '${name}': нет у ${strict.map(typeToString).join(', ')}`, loc);
                    return ANY;
                }
                if (lacking.length > 0) return ANY;
                return union(t.types.map(m => this.memberOf(m, name, indexType, loc, forWrite)));
            }
            case 'instance': {
                if (name === null) return ANY;
                const m = findMember(t.cls, name);
                if (!m) {
                    this.report(`У ${t.cls.name} нет свойства '${name}'`, loc);
                    return ANY;
                }
                if ('method' in m) {
                    if (forWrite) this.report(`Нельзя присвоить значение методу '${name}'`, loc);
                    return methodType(m.method);
                }
                return m.field ?? ANY;
            }
            default:
                return ANY;
        }
    }

    /** l.map без вызова — тип метода; неописанное — Quodvis. */
    private builtinValue(t: Type, name: string | null): Type {
        const m = name === null ? null : builtinMethod(t, name, () => undefined);
        return m ? methodValueType(m) : ANY;
    }

    // ---------- elige ----------

    private match(node: MatchNode, scope: Scope): Type {
        // remaining — что ещё может прийти в очередную ветку
        let remaining = this.expr(node.subject, scope);
        const results: Type[] = [];
        const subjectType = remaining;
        const subjectVar = node.subject.type === NodeType.IDENTIFIER ? node.subject.name : null;
        // exhausted — всё, что могло прийти, уже поймано; bools — пойманные verum/falsum (вместе покрывают Logicum)
        let exhausted = remaining.k === 'any';
        const bools = new Set<boolean>();
        for (const c of node.cases) {
            const outer = subjectVar
                ? this.narrowed(scope, new Map([[subjectVar, this.narrowByPattern(c.pattern, remaining, scope)]]))
                : scope;
            const caseScope = new Scope(outer);
            this.pattern(c.pattern, remaining, caseScope);
            if (!c.guard && !exhausted) {
                const left = this.excludeByPattern(c.pattern, remaining, scope, bools);
                if (left.length === 0) exhausted = true;
                else remaining = union(left);
            }
            if (c.guard) this.expr(c.guard, caseScope);
            if (c.body.type === NodeType.BLOCK) this.statements(c.body.body, caseScope);
            else results.push(this.expr(c.body, caseScope));
        }
        // выражение без подходящей ветки бросает исключение — это ошибка всегда; инструкция просто ничего
        // не делает — ошибка, только если варианты закрытые (genus, nihil): забытый вариант почти наверняка баг
        const closed = members(subjectType).some(m => m.k === 'instance' || m.k === 'null');
        if (!exhausted && (node.type === NodeType.MATCH_EXPR || closed)) {
            this.report(`elige разбирает не все случаи: нет ветки для ${members(remaining).map(typeToString).join(', ')} (добавь casus или casus _)`, node.loc);
        }
        return results.length > 0 ? union(results) : ANY;
    }

    /** Тип значения, совпавшего с образцом. */
    private narrowByPattern(p: PatternNode, t: Type, scope: Scope): Type {
        const pick = (keep: (m: Type) => boolean, fallback: Type) => {
            if (t.k === 'any') return fallback;
            const kept = members(t).filter(keep);
            return kept.length > 0 ? union(kept) : t;
        };
        switch (p.kind) {
            case 'wildcard': case 'binding':
                return t;
            case 'literal': {
                const lt: Type = p.value === null ? NULL : typeof p.value === 'number' ? NUM : typeof p.value === 'string' ? STR : BOOL;
                return pick(m => overlaps(m, lt), lt);
            }
            case 'object': {
                if (p.className) {
                    const ct = scope.lookup(p.className.name)?.type();
                    return ct?.k === 'class' ? instance(ct.cls) : t;
                }
                return pick(m => m.k === 'object' || m.k === 'record' || m.k === 'instance', t);
            }
            case 'array':
                return pick(m => m.k === 'series', series(ANY));
            case 'or':
                return union(p.alternatives.map(alt => this.narrowByPattern(alt, t, scope)));
        }
    }

    /**
     * Варианты типа, которые остались после ветки без si.
     * bools копит пойманные verum/falsum: Logicum исключается, когда пойманы оба.
     */
    private excludeByPattern(p: PatternNode, t: Type, scope: Scope, bools: Set<boolean>): Type[] {
        const collectBools = (q: PatternNode) => {
            if (q.kind === 'literal' && typeof q.value === 'boolean') bools.add(q.value);
            if (q.kind === 'or') q.alternatives.forEach(collectBools);
        };
        collectBools(p);
        const covers = (q: PatternNode, m: Type): boolean => {
            switch (q.kind) {
                case 'wildcard': case 'binding': return true;
                case 'literal':
                    return (q.value === null && m.k === 'null') || (m.k === 'bool' && bools.size === 2);
                case 'or': return q.alternatives.some(alt => covers(alt, m));
                case 'object': {
                    if (!q.properties.every(prop => isIrrefutable(prop.pattern))) return false;
                    // Res() — любой объект (typeof === "object"), Genus() — экземпляр genus и его наследников
                    if (!q.className) return m.k === 'object' || m.k === 'record' || m.k === 'instance' || m.k === 'series';
                    if (m.k !== 'instance') return false;
                    const ct = scope.lookup(q.className.name)?.type();
                    return ct?.k === 'class' && isSubclass(m.cls, ct.cls);
                }
                case 'array':
                    // Series(...r) — любой массив
                    return m.k === 'series' && q.elements.length === 0 && q.rest !== null;
            }
        };
        return members(t).filter(m => !covers(p, m));
    }

    /** Связывает имена образца с типами частей значения; сообщает об образцах, которые не могут совпасть. */
    private pattern(p: PatternNode, t: Type, scope: Scope): void {
        const never = (what: string) => this.report(`Образец ${what} никогда не совпадёт со значением типа ${typeToString(t)}`, p.loc);
        switch (p.kind) {
            case 'wildcard':
                return;
            case 'binding':
                scope.set(p.name, { kind: 'constans', type: () => t });
                return;
            case 'literal': {
                const lt = this.expr({ type: NodeType.LITERAL, value: p.value }, scope);
                if (!overlaps(lt, t)) never(typeToString(lt));
                return;
            }
            case 'object': {
                let narrowed: Type = t.k === 'record' || t.k === 'instance' ? t : OBJECT;
                if (p.className) {
                    const ct = scope.lookup(p.className.name)?.type();
                    if (ct?.k === 'class') {
                        narrowed = instance(ct.cls);
                        if (!overlaps(narrowed, t) || (t.k === 'instance' && !isRelated(t.cls, ct.cls))) never(ct.cls.name);
                    } else {
                        narrowed = ANY;
                    }
                } else if (!overlaps(OBJECT, t)) {
                    never('Res(...)');
                }
                if (t.k === 'any' && !p.className) narrowed = ANY;
                for (const prop of p.properties) {
                    this.pattern(prop.pattern, this.memberOf(narrowed, prop.key, null, prop.pattern.loc ?? p.loc), scope);
                }
                return;
            }
            case 'array': {
                if (isPrimitive(t) || (t.k !== 'series' && t.k !== 'any' && t.k !== 'union')) never('Series(...)');
                const element = t.k === 'series' ? t.element : ANY;
                for (const e of p.elements) this.pattern(e, element, scope);
                if (p.rest && p.rest !== C.WILDCARD) scope.set(p.rest, { kind: 'constans', type: () => series(element) });
                return;
            }
            case 'or':
                for (const alt of p.alternatives) this.pattern(alt, t, scope);
                return;
        }
    }
}

/** Позиция начала выражения (у вызова и доступа к свойству собственная позиция — у скобки или точки). */
function startOf(node: ASTNode): SourceLoc | undefined {
    switch (node.type) {
        case NodeType.CALL_EXPR: return startOf(node.callee);
        case NodeType.MEMBER_EXPR: return startOf(node.object);
        case NodeType.BINARY_EXPR:
        case NodeType.ASSIGNMENT_EXPR: return startOf(node.left);
        case NodeType.CONDITIONAL_EXPR: return startOf(node.test);
        default: return node.loc;
    }
}

/** Есть ли свойство у значения типа t (без диагностик); о чём ничего не известно — есть. */
function hasMember(t: Type, name: string): boolean {
    switch (t.k) {
        case 'null': return false;
        case 'record': return t.fields.has(name);
        case 'instance': return findMember(t.cls, name) !== null;
        case 'class': return name === 'name' || name === 'prototype' || findStatic(t.cls, name) !== null;
        default: return true;
    }
}

function members(t: Type): readonly Type[] {
    return t.k === 'union' ? t.types : [t];
}

function withoutNull(t: Type): Type {
    if (t.k === 'union') return union(t.types.filter(m => m.k !== 'null'));
    return t;
}

function isRelated(a: ClassInfo, b: ClassInfo): boolean {
    const chain = (c: ClassInfo | null): ClassInfo[] => (c ? [c, ...chain(c.parent)] : []);
    return chain(a).includes(b) || chain(b).includes(a);
}

function setFieldType(cls: ClassInfo, name: string, t: Type): void {
    for (let c: ClassInfo | null = cls; c; c = c.parent) {
        if (c.fields.has(name)) {
            c.fields.set(name, t);
            return;
        }
    }
}

/** Все `ipse.x = ...` (и `ipse.x += ...`) в теле метода — поля genus. */
function collectFields(node: ASTNode, fields: Map<string, Type | undefined>): void {
    if (node.type === NodeType.ASSIGNMENT_EXPR && node.left.type === NodeType.MEMBER_EXPR && !node.left.computed
        && node.left.object.type === NodeType.THIS_EXPR && node.left.property.type === NodeType.IDENTIFIER
        && !fields.has(node.left.property.name)) {
        fields.set(node.left.property.name, undefined);
    }
    for (const child of children(node)) collectFields(child, fields);
}
