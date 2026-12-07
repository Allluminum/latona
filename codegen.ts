// codegen.ts — AST → JavaScript.
// Выражения печатаются с учётом приоритетов: скобки ставятся только там, где они нужны.
import {
    NodeType, type ASTNode, type BlockNode, type ClassDeclNode, type CreateExpressionNode, type DeclarationNode,
    type LiteralNode, type MatchCase, type MatchNode, type PatternNode, type Param, isIrrefutable
} from './ast.js';
import * as C from './constants.js';

/** Приоритеты операторов JS (чем больше, тем сильнее связывает). */
const PREC = {
    ASSIGN: 2, // а также лямбда
    CONDITIONAL: 3,
    UNARY: 14,
    POSTFIX: 17, // вызов, доступ к свойству
    PRIMARY: 18,
} as const;

const BINARY_PREC: Readonly<Record<string, number>> = {
    '||': 4,
    '&&': 5,
    '==': 8, '!=': 8,
    '<': 9, '>': 9, '<=': 9, '>=': 9, est: 9,
    '+': 11, '-': 11,
    '*': 12, '/': 12, '%': 12,
};

/** Сравнение в Latona всегда строгое: == → ===, != → !== (без неявных приведений JS); est → instanceof. */
const JS_OPERATOR: Readonly<Record<string, string>> = { '==': '===', '!=': '!==', est: 'instanceof' };

/** Инструкции, после которых управление не идёт дальше. */
const JUMP_STATEMENTS: ReadonlySet<NodeType> = new Set([
    NodeType.RETURN_STATEMENT, NodeType.BREAK_STATEMENT, NodeType.CONTINUE_STATEMENT, NodeType.THROW_STATEMENT,
]);

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Текст внутри `...`: экранируем то, что JS прочитал бы иначе (\, `, ${, переводы строк). */
function escapeTemplate(text: string): string {
    return text
        .replace(/\\/g, '\\\\')
        .replace(/`/g, '\\`')
        .replace(/\$\{/g, '\\${')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n');
}

/** Что образец проверяет и какие имена связывает (имя → путь к значению). */
interface CompiledPattern {
    conditions: string[];
    bindings: Array<[string, string]>;
}

export class CodeGenerator {
    private depth = 0;
    /** Счётчик elige: временные имена $elige1, $elige2 … (в Latona `$` в именах нет — конфликтов не будет). */
    private matchCounter = 0;

    public generate(ast: ASTNode): string {
        if (ast.type !== NodeType.PROGRAM) throw new Error('CodeGenerator ожидает Program');
        return ast.body.map(stmt => this.statement(stmt)).join('\n\n') + '\n';
    }

    // ---------- инструкции ----------

    private pad(): string {
        return '  '.repeat(this.depth);
    }

    private statement(node: ASTNode): string {
        return this.pad() + this.statementBody(node);
    }

    private statementBody(node: ASTNode): string {
        switch (node.type) {
            case NodeType.DECLARATION:
                return this.declaration(node) + ';';
            case NodeType.FUNCTION_DECL:
                return `function ${node.name}(${paramList(node.params)}) ${this.block(node.body)}`;
            case NodeType.IF_STATEMENT: {
                const head = `if (${this.expr(node.condition)}) ${this.block(node.thenBranch)}`;
                if (!node.elseBranch) return head;
                // else if — продолжение той же строки, без отступа
                return `${head} else ${node.elseBranch.type === NodeType.IF_STATEMENT ? this.statementBody(node.elseBranch) : this.block(node.elseBranch)}`;
            }
            case NodeType.WHILE_STATEMENT:
                return `while (${this.expr(node.condition)}) ${this.block(node.body)}`;
            case NodeType.FOR_STATEMENT: {
                const init = node.init === null ? ''
                    : node.init.type === NodeType.DECLARATION ? this.declaration(node.init)
                    : this.expr(node.init);
                const condition = node.condition ? ' ' + this.expr(node.condition) : '';
                const increment = node.increment ? ' ' + this.expr(node.increment) : '';
                return `for (${init};${condition};${increment}) ${this.block(node.body)}`;
            }
            case NodeType.FOR_OF_STATEMENT:
                return `for (let ${node.variable} of ${this.expr(node.iterable, PREC.ASSIGN)}) ${this.block(node.body)}`;
            case NodeType.RETURN_STATEMENT:
                return `return ${this.expr(node.argument)};`;
            case NodeType.BREAK_STATEMENT:
                return 'break;';
            case NodeType.CONTINUE_STATEMENT:
                return 'continue;';
            case NodeType.THROW_STATEMENT:
                return `throw ${this.expr(node.argument)};`;
            case NodeType.TRY_STATEMENT: {
                let code = `try ${this.block(node.block)}`;
                if (node.handler) {
                    const param = node.handler.param ? ` (${node.handler.param})` : '';
                    code += ` catch${param} ${this.block(node.handler.body)}`;
                }
                if (node.finalizer) code += ` finally ${this.block(node.finalizer)}`;
                return code;
            }
            case NodeType.EXPRESSION_STATEMENT: {
                const code = this.expr(node.expression);
                // `{` в начале инструкции JS читает как блок, `function` — как объявление
                return (/^(\{|function\b)/.test(code) ? `(${code})` : code) + ';';
            }
            case NodeType.BLOCK:
                return this.block(node);
            case NodeType.CLASS_DECL:
                return this.classDeclaration(node);
            case NodeType.MATCH_STATEMENT:
                return this.matchStatement(node);
            default:
                throw new Error(`Внутренняя ошибка: ${node.type} не является инструкцией`);
        }
    }

    /** Без завершающей ';' — нужна и как инструкция, и как init в for. */
    private declaration(node: DeclarationNode): string {
        // без инициализатора бывает только после хоистинга varia → `let name`
        if (!node.initializer) return `let ${node.name}`;
        const kind = node.kind === C.KEYWORDS.CONSTANS ? 'const' : 'let';
        return `${kind} ${node.name} = ${this.expr(node.initializer, PREC.ASSIGN)}`;
    }

    private classDeclaration(node: ClassDeclNode): string {
        const head = `class ${node.name}${node.superClass ? ` extends ${node.superClass.name}` : ''}`;
        if (node.methods.length === 0) return `${head} {}`;
        this.depth++;
        const methods = node.methods.map(m => {
            const name = m.name === C.CONSTRUCTOR_NAME ? 'constructor' : m.name;
            return `${this.pad()}${m.isStatic ? 'static ' : ''}${name}(${paramList(m.params)}) ${this.block(m.body)}`;
        });
        this.depth--;
        return `${head} {\n${methods.join('\n\n')}\n${this.pad()}}`;
    }

    // ---------- elige ----------

    /**
     * Инструкция:
     *   elige$1: {
     *     const $elige1 = subject;
     *     if (условия) { const n = $elige1; if (guard) { тело; break elige$1; } }
     *     ...
     *   }
     * Блок с меткой, а не цепочка else if — чтобы ветка с ложным guard передавала ход следующей.
     * frange/perge внутри веток относятся к внешнему циклу (break без метки не выходит из блока с меткой).
     */
    private matchStatement(node: MatchNode): string {
        const id = ++this.matchCounter;
        const subject = `$elige${id}`;
        const label = `elige$${id}`;
        this.depth++;
        const lines = [`${this.pad()}const ${subject} = ${this.expr(node.subject, PREC.ASSIGN)};`];
        node.cases.forEach((c, i) => {
            lines.push(...this.matchCase(c, subject, () => {
                const statements = c.body.type === NodeType.BLOCK ? c.body.body : [{ type: NodeType.EXPRESSION_STATEMENT, expression: c.body } as const];
                const code = statements.map(s => this.statement(s));
                // выход из elige не нужен в последней ветке и после reddo/frange/perge/iace
                const last = statements[statements.length - 1];
                const jumps = last !== undefined && JUMP_STATEMENTS.has(last.type);
                return i < node.cases.length - 1 && !jumps ? [...code, `${this.pad()}break ${label};`] : code;
            }));
        });
        this.depth--;
        return `${label}: {\n${lines.join('\n')}\n${this.pad()}}`;
    }

    /** Выражение: (($elige1) => { if (...) { ...; return значение; } ... throw ... })(subject) */
    private matchExpression(node: MatchNode): string {
        const id = ++this.matchCounter;
        const subject = `$elige${id}`;
        this.depth++;
        const lines: string[] = [];
        for (const c of node.cases) {
            lines.push(...this.matchCase(c, subject, () => [`${this.pad()}return ${this.expr(c.body)};`]));
        }
        if (!node.cases.some(c => !c.guard && isIrrefutable(c.pattern))) {
            lines.push(`${this.pad()}throw new Error("elige: nullus casus congruit (" + String(${subject}) + ")");`);
        }
        this.depth--;
        return `((${subject}) => {\n${lines.join('\n')}\n${this.pad()}})(${this.expr(node.subject, PREC.ASSIGN)})`;
    }

    private matchCase(c: MatchCase, subject: string, body: () => string[]): string[] {
        const { conditions, bindings } = this.compilePattern(c.pattern, subject);
        const lines: string[] = [];
        let opened = 0;
        const open = (header: string) => {
            lines.push(`${this.pad()}${header}{`);
            this.depth++;
            opened++;
        };
        open(conditions.length > 0 ? `if (${conditions.join(' && ')}) ` : '');
        for (const [name, path] of bindings) lines.push(`${this.pad()}const ${name} = ${path};`);
        if (c.guard) open(`if (${this.expr(c.guard)}) `);
        lines.push(...body());
        while (opened-- > 0) {
            this.depth--;
            lines.push(`${this.pad()}}`);
        }
        return lines;
    }

    private compilePattern(p: PatternNode, path: string): CompiledPattern {
        switch (p.kind) {
            case 'wildcard':
                return { conditions: [], bindings: [] };
            case 'binding':
                return { conditions: [], bindings: [[p.name, path]] };
            case 'literal':
                return { conditions: [`${path} === ${this.literal({ type: NodeType.LITERAL, value: p.value })[0]}`], bindings: [] };
            case 'object': {
                const result: CompiledPattern = {
                    conditions: [p.className ? `${path} instanceof ${p.className.name}` : `typeof ${path} === "object" && ${path} !== null`],
                    bindings: [],
                };
                for (const { key, pattern } of p.properties) {
                    const sub = IDENTIFIER_RE.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
                    result.conditions.push(`${JSON.stringify(key)} in ${path}`);
                    merge(result, this.compilePattern(pattern, sub));
                }
                return result;
            }
            case 'array': {
                const n = p.elements.length;
                const result: CompiledPattern = {
                    conditions: [`Array.isArray(${path})`, `${path}.length ${p.rest !== null ? '>=' : '==='} ${n}`],
                    bindings: [],
                };
                p.elements.forEach((e, i) => merge(result, this.compilePattern(e, `${path}[${i}]`)));
                if (p.rest !== null && p.rest !== C.WILDCARD) result.bindings.push([p.rest, `${path}.slice(${n})`]);
                return result;
            }
            case 'or': {
                // имена в альтернативах запрещены (resolve), поэтому только условия
                const alternatives = p.alternatives.map(alt => {
                    const conditions = this.compilePattern(alt, path).conditions;
                    return conditions.length === 0 ? 'true' : conditions.length === 1 ? conditions[0] : `(${conditions.join(' && ')})`;
                });
                return { conditions: [`(${alternatives.join(' || ')})`], bindings: [] };
            }
        }
    }

    private block(node: BlockNode): string {
        if (node.body.length === 0) return '{}';
        this.depth++;
        const lines = node.body.map(stmt => this.statement(stmt));
        this.depth--;
        return `{\n${lines.join('\n')}\n${this.pad()}}`;
    }

    // ---------- выражения ----------

    /** Код выражения; если его приоритет ниже minPrec — в скобках. */
    private expr(node: ASTNode, minPrec = 0): string {
        const [code, prec] = this.exprWithPrec(node);
        return prec < minPrec ? `(${code})` : code;
    }

    private exprWithPrec(node: ASTNode): [string, number] {
        switch (node.type) {
            case NodeType.LITERAL:
                return this.literal(node);

            case NodeType.IDENTIFIER:
                // scribe — встроенная печать
                return [node.name === C.KEYWORDS.SCRIBE ? 'console.log' : node.name, PREC.PRIMARY];

            case NodeType.BINARY_EXPR: {
                const prec = BINARY_PREC[node.operator];
                if (prec === undefined) throw new Error(`Внутренняя ошибка: неизвестный оператор '${node.operator}'`);
                // левоассоциативность: справа скобки нужны уже при равном приоритете (a - (b - c))
                const op = JS_OPERATOR[node.operator] ?? node.operator;
                return [`${this.expr(node.left, prec)} ${op} ${this.expr(node.right, prec + 1)}`, prec];
            }

            case NodeType.UNARY_EXPR: {
                const arg = this.expr(node.argument, PREC.UNARY);
                // `- -x` нельзя склеивать в `--x`
                const code = node.operator === '-' && arg.startsWith('-') ? `-(${arg})` : `${node.operator}${arg}`;
                return [code, PREC.UNARY];
            }

            case NodeType.ASSIGNMENT_EXPR:
                return [`${this.expr(node.left, PREC.POSTFIX)} ${node.operator} ${this.expr(node.right, PREC.ASSIGN)}`, PREC.ASSIGN];

            case NodeType.CONDITIONAL_EXPR: {
                const test = this.expr(node.test, PREC.CONDITIONAL + 1);
                return [`${test} ? ${this.expr(node.consequent, PREC.ASSIGN)} : ${this.expr(node.alternate, PREC.ASSIGN)}`, PREC.CONDITIONAL];
            }

            case NodeType.FUNCTION_EXPR: {
                const params = paramList(node.params);
                if (!node.arrow) {
                    if (node.body.type !== NodeType.BLOCK) throw new Error('Внутренняя ошибка: у functio-выражения тело должно быть блоком');
                    return [`function ${node.name ?? ''}(${params}) ${this.block(node.body)}`, PREC.PRIMARY];
                }
                if (node.body.type === NodeType.BLOCK) return [`(${params}) => ${this.block(node.body)}`, PREC.ASSIGN];
                const body = this.expr(node.body, PREC.ASSIGN);
                // объект после => JS читает как блок
                return [`(${params}) => ${body.startsWith('{') ? `(${body})` : body}`, PREC.ASSIGN];
            }

            case NodeType.CALL_EXPR: {
                const args = node.arguments.map(arg => this.expr(arg, PREC.ASSIGN)).join(', ');
                return [`${this.expr(node.callee, PREC.POSTFIX)}(${args})`, PREC.POSTFIX];
            }

            case NodeType.MEMBER_EXPR: {
                // у числового литерала точка читается как дробная часть: 1.toString() — ошибка
                const object = node.object.type === NodeType.LITERAL && typeof node.object.value === 'number'
                    ? `(${this.expr(node.object)})`
                    : this.expr(node.object, PREC.POSTFIX);
                if (node.computed) return [`${object}[${this.expr(node.property)}]`, PREC.POSTFIX];
                if (node.property.type !== NodeType.IDENTIFIER) throw new Error('Внутренняя ошибка: свойство после точки должно быть именем');
                return [`${object}.${node.property.name}`, PREC.POSTFIX];
            }

            case NodeType.CREATE_EXPRESSION:
                return [this.create(node), PREC.PRIMARY];

            case NodeType.NEW_EXPR:
                return [`new ${node.callee.name}(${node.arguments.map(a => this.expr(a, PREC.ASSIGN)).join(', ')})`, PREC.POSTFIX];

            case NodeType.MATCH_EXPR:
                return [this.matchExpression(node), PREC.POSTFIX];

            case NodeType.THIS_EXPR:
                return ['this', PREC.PRIMARY];

            case NodeType.SUPER_EXPR:
                return ['super', PREC.PRIMARY];

            case NodeType.TEMPLATE_LITERAL: {
                const code = node.quasis.map((q, i) => escapeTemplate(q) + (i < node.expressions.length ? `\${${this.expr(node.expressions[i])}}` : ''));
                return [`\`${code.join('')}\``, PREC.PRIMARY];
            }

            default:
                throw new Error(`Внутренняя ошибка: ${node.type} не является выражением`);
        }
    }

    private literal(node: LiteralNode): [string, number] {
        const v = node.value;
        if (v === null) return ['null', PREC.PRIMARY];
        if (typeof v === 'string') return [JSON.stringify(v), PREC.PRIMARY];
        if (Object.is(v, -0)) return ['-0', PREC.UNARY]; // String(-0) === "0"
        if (typeof v === 'number' && v < 0) return [String(v), PREC.UNARY];
        return [String(v), PREC.PRIMARY];
    }

    /** Series → [a, b]; Res → { key: v, "a b": v, [expr]: v }. */
    private create(node: CreateExpressionNode): string {
        if (node.className === 'Series') {
            return `[${node.elements.map(el => this.expr(el, PREC.ASSIGN)).join(', ')}]`;
        }
        if (node.properties.length === 0) return '{}';
        const props = node.properties.map(({ key, value }) => `${this.propertyKey(key)}: ${this.expr(value, PREC.ASSIGN)}`);
        return `{ ${props.join(', ')} }`;
    }

    private propertyKey(key: ASTNode): string {
        if (key.type === NodeType.LITERAL) {
            if (typeof key.value === 'string') return IDENTIFIER_RE.test(key.value) ? key.value : JSON.stringify(key.value);
            if (typeof key.value === 'number' && key.value >= 0) return String(key.value);
        }
        return `[${this.expr(key, PREC.ASSIGN)}]`;
    }
}

/** Типы параметров стираются. */
function paramList(params: Param[]): string {
    return params.map(p => p.name).join(', ');
}

function merge(target: CompiledPattern, source: CompiledPattern): void {
    target.conditions.push(...source.conditions);
    target.bindings.push(...source.bindings);
}
