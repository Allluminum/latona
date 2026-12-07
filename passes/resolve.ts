// resolve.ts — семантический анализ: области видимости и имена.
//
// Ловит на этапе компиляции то, что иначе упало бы в рантайме (или молча сработало бы не так):
//   - неизвестное имя (опечатка, `try` вместо конструкции языка, присваивание без varia);
//   - использование до объявления в той же функции (TDZ у let/const);
//   - присваивание константе;
//   - повторное объявление в одной области, повторяющиеся параметры;
//   - reddo вне функции, frange/perge вне цикла;
//   - ipse вне метода, superior вне наследника, initium наследника без superior(...);
//   - elige: недостижимые ветки, связывание имён внутри альтернатив (|);
//   - имена, которые нельзя использовать в сгенерированном JS (class, new, ...).
//
// Проход только читает AST и возвращает список диагностик; запускается после хоистинга,
// поэтому видит тот порядок объявлений, который попадёт в JS.
import { NodeType, type ASTNode, type BlockNode, type ClassDeclNode, type MatchNode, type PatternNode, type Param, isIrrefutable } from '../ast.js';
import type { Diagnostic, SourceLoc } from '../diagnostics.js';
import { children, some } from './visit.js';
import * as C from '../constants.js';

type BindingKind = 'varia' | 'constans' | 'functio' | 'param' | 'genus';

/** Где мы относительно genus: ipse доступен в методах и в лямбдах внутри них, но не в functio. */
interface ClassContext {
    hasSuper: boolean;
    isConstructor: boolean;
}

interface Binding {
    kind: BindingKind;
    /** false — объявление ещё не выполнено (временная мёртвая зона let/const). */
    initialized: boolean;
    /** В какой функции объявлено: к имени из внешней функции можно обратиться раньше — вызов будет позже. */
    functionDepth: number;
}

class Scope {
    private readonly bindings = new Map<string, Binding>();

    constructor(public readonly parent: Scope | null, public readonly functionDepth: number) {}

    lookup(name: string): Binding | undefined {
        return this.bindings.get(name) ?? this.parent?.lookup(name);
    }

    has(name: string): boolean {
        return this.bindings.has(name);
    }

    set(name: string, binding: Binding): void {
        this.bindings.set(name, binding);
    }
}

/** Глобальные имена среды выполнения JS (Math, JSON, Number, undefined, ...) доступны без объявления. */
const JS_GLOBALS: ReadonlySet<string> = new Set(Object.getOwnPropertyNames(globalThis));

/** Слова, которые нельзя использовать как имена в сгенерированном JS. */
const JS_RESERVED: ReadonlySet<string> = new Set([
    'arguments', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
    'delete', 'do', 'else', 'enum', 'eval', 'export', 'extends', 'false', 'finally', 'for', 'function',
    'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null', 'package',
    'private', 'protected', 'public', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true',
    'try', 'typeof', 'var', 'void', 'while', 'with', 'yield',
    // через него работает scribe
    'console',
]);

const KIND_NAMES: Record<BindingKind, string> = {
    varia: 'переменная',
    constans: 'константа',
    functio: 'функция',
    param: 'параметр',
    genus: 'genus',
};

/** Имена, которые нельзя дать genus: они встроены в crea. */
const BUILTIN_CLASSES: ReadonlySet<string> = new Set([C.CLASS_RES, C.CLASS_SERIES]);

export function resolve(program: ASTNode): Diagnostic[] {
    const r = new Resolver();
    if (program.type !== NodeType.PROGRAM) throw new Error('resolve ожидает Program');
    r.statements(program.body, new Scope(null, 0));
    return r.diagnostics.sort((a, b) => (a.loc?.line ?? 0) - (b.loc?.line ?? 0) || (a.loc?.col ?? 0) - (b.loc?.col ?? 0));
}

class Resolver {
    readonly diagnostics: Diagnostic[] = [];
    /** Глубина циклов в текущей функции (frange/perge не пересекают границу функции). */
    private loopDepth = 0;
    private classContext: ClassContext | null = null;

    private report(message: string, loc: SourceLoc | undefined): void {
        this.diagnostics.push({ message, loc });
    }

    /**
     * Тело блока: сначала все объявления блока регистрируются (функции — сразу инициализированы,
     * как в JS; varia/constans — в мёртвой зоне), потом инструкции обходятся по порядку.
     */
    statements(body: ASTNode[], scope: Scope): void {
        for (const stmt of body) {
            if (stmt.type === NodeType.DECLARATION) {
                this.declare(scope, stmt.name, stmt.kind === C.KEYWORDS.CONSTANS ? 'constans' : 'varia', stmt.loc);
            } else if (stmt.type === NodeType.FUNCTION_DECL) {
                this.declare(scope, stmt.name, 'functio', stmt.loc);
            } else if (stmt.type === NodeType.CLASS_DECL) {
                // как class в JS: до объявления — мёртвая зона
                this.declare(scope, stmt.name, 'genus', stmt.loc, false);
            }
        }
        for (const stmt of body) this.statement(stmt, scope);
    }

    /** initialized по умолчанию: функции и параметры имеют значение сразу, varia/constans — после объявления. */
    private declare(scope: Scope, name: string, kind: BindingKind, loc: SourceLoc | undefined,
                    initialized = kind === 'functio' || kind === 'param'): void {
        if (JS_RESERVED.has(name)) {
            this.report(`Имя '${name}' зарезервировано в JavaScript, выбери другое`, loc);
        }
        if (scope.has(name)) {
            this.report(`'${name}' уже объявлено в этой области`, loc);
            return;
        }
        scope.set(name, { kind, initialized, functionDepth: scope.functionDepth });
    }

    private block(node: BlockNode, scope: Scope): void {
        this.statements(node.body, new Scope(scope, scope.functionDepth));
    }

    private loopBody(node: BlockNode, scope: Scope): void {
        this.loopDepth++;
        this.block(node, scope);
        this.loopDepth--;
    }

    /**
     * Тело функции (блок или выражение лямбды): новая область, свой счётчик циклов.
     * classContext: для метода — его контекст, для лямбды — 'inherit' (this лексический), для functio — null.
     */
    private functionBody(params: Param[], body: ASTNode, scope: Scope, loc: SourceLoc | undefined,
                         classContext: ClassContext | null | 'inherit' = null): void {
        const fnScope = new Scope(scope, scope.functionDepth + 1);
        for (const param of params) this.declare(fnScope, param.name, 'param', param.loc ?? loc);
        const outerLoops = this.loopDepth;
        const outerClass = this.classContext;
        this.loopDepth = 0;
        if (classContext !== 'inherit') this.classContext = classContext;
        // параметры и тело — одна область: `functio f(a) { varia a = 1 }` — повторное объявление
        if (body.type === NodeType.BLOCK) this.statements(body.body, fnScope);
        else this.expression(body, fnScope);
        this.loopDepth = outerLoops;
        this.classContext = outerClass;
    }

    private classDeclaration(node: ClassDeclNode, scope: Scope): void {
        if (BUILTIN_CLASSES.has(node.name)) {
            this.report(`Имя '${node.name}' занято встроенным crea ${node.name}(...), выбери другое`, node.loc);
        }
        if (node.superClass) {
            const parent = this.reference(node.superClass.name, node.superClass.loc, scope);
            if (parent?.kind === 'functio') this.report(`'${node.superClass.name}' — функция, наследовать можно только от genus`, node.superClass.loc);
        }
        // у статических и обычных методов разные пространства имён (как в JS)
        const seen = new Set<string>();
        for (const method of node.methods) {
            const key = `${method.isStatic ? 'static ' : ''}${method.name}`;
            if (seen.has(key)) this.report(`${method.isStatic ? 'Метод communis' : 'Метод'} '${method.name}' уже объявлен в genus ${node.name}`, method.loc);
            seen.add(key);
            if (method.isStatic && method.name === C.CONSTRUCTOR_NAME) {
                this.report(`${C.CONSTRUCTOR_NAME} не может быть communis`, method.loc);
            }
            if (method.name === 'constructor') {
                this.report(`Конструктор в genus называется ${C.CONSTRUCTOR_NAME}, а не constructor`, method.loc);
            }
            const isConstructor = method.name === C.CONSTRUCTOR_NAME && !method.isStatic;
            if (isConstructor && node.superClass && !some(method.body, isSuperCall)) {
                this.report(`initium наследника должен вызвать superior(...) — конструктор genus ${node.superClass.name}`, method.loc);
            }
            this.functionBody(method.params, method.body, scope, method.loc, { hasSuper: node.superClass !== null, isConstructor });
        }
        const binding = scope.lookup(node.name);
        if (binding) binding.initialized = true;
    }

    private statement(node: ASTNode, scope: Scope): void {
        switch (node.type) {
            case NodeType.DECLARATION: {
                if (node.initializer) this.expression(node.initializer, scope);
                const binding = scope.lookup(node.name);
                if (binding) binding.initialized = true;
                return;
            }
            case NodeType.FUNCTION_DECL:
                this.functionBody(node.params, node.body, scope, node.loc);
                return;
            case NodeType.CLASS_DECL:
                this.classDeclaration(node, scope);
                return;
            case NodeType.IF_STATEMENT:
                this.expression(node.condition, scope);
                this.block(node.thenBranch, scope);
                if (node.elseBranch?.type === NodeType.IF_STATEMENT) this.statement(node.elseBranch, scope);
                else if (node.elseBranch) this.block(node.elseBranch, scope);
                return;
            case NodeType.WHILE_STATEMENT:
                this.expression(node.condition, scope);
                this.loopBody(node.body, scope);
                return;
            case NodeType.FOR_OF_STATEMENT: {
                this.expression(node.iterable, scope);
                const forScope = new Scope(scope, scope.functionDepth);
                this.declare(forScope, node.variable, 'varia', node.loc, true);
                this.loopBody(node.body, forScope);
                return;
            }
            case NodeType.BREAK_STATEMENT:
            case NodeType.CONTINUE_STATEMENT:
                if (this.loopDepth === 0) {
                    const word = node.type === NodeType.BREAK_STATEMENT ? C.KEYWORDS.FRANGE : C.KEYWORDS.PERGE;
                    this.report(`${word} можно использовать только внутри цикла (dum, pro)`, node.loc);
                }
                return;
            case NodeType.THROW_STATEMENT:
                this.expression(node.argument, scope);
                return;
            case NodeType.TRY_STATEMENT:
                this.block(node.block, scope);
                if (node.handler) {
                    const catchScope = new Scope(scope, scope.functionDepth);
                    if (node.handler.param) this.declare(catchScope, node.handler.param, 'param', node.loc);
                    this.block(node.handler.body, catchScope);
                }
                if (node.finalizer) this.block(node.finalizer, scope);
                return;
            case NodeType.FOR_STATEMENT: {
                // переменная из заголовка видна только внутри цикла
                const forScope = new Scope(scope, scope.functionDepth);
                if (node.init) this.statements([node.init], forScope);
                if (node.condition) this.expression(node.condition, forScope);
                if (node.increment) this.expression(node.increment, forScope);
                this.loopBody(node.body, forScope);
                return;
            }
            case NodeType.RETURN_STATEMENT:
                if (scope.functionDepth === 0) this.report('reddo можно использовать только внутри functio', node.loc);
                this.expression(node.argument, scope);
                return;
            case NodeType.BLOCK:
                this.block(node, scope);
                return;
            default:
                // инструкция-выражение (в т.ч. голое выражение в for-init)
                this.expression(node, scope);
        }
    }

    private expression(node: ASTNode, scope: Scope): void {
        switch (node.type) {
            case NodeType.IDENTIFIER:
                this.reference(node.name, node.loc, scope);
                return;
            case NodeType.ASSIGNMENT_EXPR:
                if (node.left.type === NodeType.IDENTIFIER) this.assignTarget(node.left.name, node.left.loc, scope);
                else this.expression(node.left, scope);
                this.expression(node.right, scope);
                return;
            case NodeType.FUNCTION_EXPR: {
                // имя functio-выражения видно только внутри него самого
                let outer = scope;
                if (node.name) {
                    outer = new Scope(scope, scope.functionDepth);
                    this.declare(outer, node.name, 'functio', node.loc);
                }
                this.functionBody(node.params, node.body, outer, node.loc, node.arrow ? 'inherit' : null);
                return;
            }
            case NodeType.THIS_EXPR:
                if (!this.classContext) this.report('ipse можно использовать только в методах genus (и в лямбдах внутри них)', node.loc);
                return;
            case NodeType.SUPER_EXPR:
                if (!this.classContext?.hasSuper) this.report('superior можно использовать только в методах genus-наследника (genus A ex B)', node.loc);
                return;
            case NodeType.CALL_EXPR:
                if (node.callee.type === NodeType.SUPER_EXPR && this.classContext?.hasSuper && !this.classContext.isConstructor) {
                    this.report('superior(...) можно вызвать только в initium; в методе — superior.methodus(...)', node.callee.loc);
                }
                for (const child of children(node)) this.expression(child, scope);
                return;
            case NodeType.MATCH_STATEMENT:
            case NodeType.MATCH_EXPR:
                this.match(node, scope);
                return;
            case NodeType.NEW_EXPR: {
                const binding = this.reference(node.callee.name, node.callee.loc, scope);
                if (binding?.kind === 'functio') this.report(`crea ожидает genus, а '${node.callee.name}' — функция`, node.callee.loc);
                for (const arg of node.arguments) this.expression(arg, scope);
                return;
            }
            case NodeType.MEMBER_EXPR:
                this.expression(node.object, scope);
                // o.prop — имя свойства, а не переменная
                if (node.computed) this.expression(node.property, scope);
                return;
            default:
                for (const child of children(node)) this.expression(child, scope);
        }
    }

    private match(node: MatchNode, scope: Scope): void {
        this.expression(node.subject, scope);
        let catchAll = false;
        for (const c of node.cases) {
            if (catchAll) this.report('Ветка никогда не выполнится: выше есть casus, который подходит под любое значение', c.loc);
            const caseScope = new Scope(scope, scope.functionDepth);
            this.pattern(c.pattern, caseScope, scope);
            if (c.guard) this.expression(c.guard, caseScope);
            if (c.body.type === NodeType.BLOCK) this.statements(c.body.body, caseScope);
            else this.expression(c.body, caseScope);
            if (!c.guard && isIrrefutable(c.pattern)) catchAll = true;
        }
    }

    /** Связанные имена — в области ветки; имена genus — ссылки во внешней области. */
    private pattern(p: PatternNode, caseScope: Scope, outer: Scope): void {
        switch (p.kind) {
            case 'binding':
                this.declare(caseScope, p.name, 'constans', p.loc, true);
                return;
            case 'object':
                if (p.className) {
                    const binding = this.reference(p.className.name, p.className.loc, outer);
                    if (binding?.kind === 'functio') this.report(`В образце ожидается genus, а '${p.className.name}' — функция`, p.className.loc);
                }
                for (const prop of p.properties) this.pattern(prop.pattern, caseScope, outer);
                return;
            case 'array':
                for (const e of p.elements) this.pattern(e, caseScope, outer);
                if (p.rest && p.rest !== C.WILDCARD) this.declare(caseScope, p.rest, 'constans', p.loc, true);
                return;
            case 'or':
                for (const alt of p.alternatives) {
                    if (bindsNames(alt)) this.report('В альтернативах (|) нельзя связывать имена — непонятно, какое значение они получат; используй _', alt.loc);
                    this.pattern(alt, caseScope, outer);
                }
                return;
            case 'wildcard':
            case 'literal':
                return;
        }
    }

    private reference(name: string, loc: SourceLoc | undefined, scope: Scope): Binding | undefined {
        if (name === C.KEYWORDS.SCRIBE) return undefined;
        const binding = scope.lookup(name);
        if (!binding) {
            if (!JS_GLOBALS.has(name)) this.report(`Неизвестное имя '${name}'`, loc);
            return undefined;
        }
        if (!binding.initialized && binding.functionDepth === scope.functionDepth) {
            this.report(`'${name}' используется до объявления`, loc);
        }
        return binding;
    }

    private assignTarget(name: string, loc: SourceLoc | undefined, scope: Scope): void {
        if (name === C.KEYWORDS.SCRIBE) {
            this.report('Нельзя присвоить значение scribe', loc);
            return;
        }
        const binding = scope.lookup(name);
        if (!binding) {
            this.report(JS_GLOBALS.has(name)
                ? `Нельзя присвоить встроенному имени '${name}'`
                : `Присваивание необъявленному имени '${name}': объяви его через varia`, loc);
            return;
        }
        if (binding.kind === 'constans' || binding.kind === 'functio' || binding.kind === 'genus') {
            this.report(`Нельзя присвоить значение '${name}': это ${KIND_NAMES[binding.kind]}`, loc);
            return;
        }
        this.reference(name, loc, scope);
    }
}

function isSuperCall(node: ASTNode): boolean {
    return node.type === NodeType.CALL_EXPR && node.callee.type === NodeType.SUPER_EXPR;
}

function bindsNames(p: PatternNode): boolean {
    switch (p.kind) {
        case 'binding': return true;
        case 'object': return p.properties.some(prop => bindsNames(prop.pattern));
        case 'array': return (p.rest !== null && p.rest !== C.WILDCARD) || p.elements.some(bindsNames);
        case 'or': return p.alternatives.some(bindsNames);
        default: return false;
    }
}
