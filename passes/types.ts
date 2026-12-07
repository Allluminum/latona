// types.ts — модель типов для passes/typecheck.ts.
//
// Типизация постепенная: Quodvis (any) совместим со всем в обе стороны, поэтому код без аннотаций
// и значения из JS (Math, JSON, методы строк и массивов) не дают ложных ошибок.

export type Type =
    | { k: 'num' } | { k: 'str' } | { k: 'bool' } | { k: 'null' } | { k: 'any' }
    /** Res без известной формы (аннотация `Res`). */
    | { k: 'object' }
    /** crea Res(a : 1, b : "x") — объект с известными полями. */
    | { k: 'record'; fields: ReadonlyMap<string, Type> }
    | { k: 'series'; element: Type }
    /** params = null — любая функция (аннотация `Functio`, функции JS). */
    | { k: 'fn'; params: readonly Type[] | null; returns: Type }
    /** Экземпляр genus. */
    | { k: 'instance'; cls: ClassInfo }
    /** Сам genus как значение (то, что стоит после crea и est). */
    | { k: 'class'; cls: ClassInfo }
    | { k: 'union'; types: readonly Type[] };

export interface MethodInfo {
    params: Type[];
    /** Тип результата: аннотация или вывод по reddo (лениво, см. typecheck). */
    returns: () => Type;
    /** Проверить тело метода, если ещё не проверено. */
    finish?: () => void;
}

export interface ClassInfo {
    name: string;
    parent: ClassInfo | null;
    /** Поля — всё, что присваивается через ipse.x = ... в методах; тип undefined — ещё не известен. */
    fields: Map<string, Type | undefined>;
    methods: Map<string, MethodInfo>;
    /** communis-методы: вызываются на самом genus (A.creo()), наследуются. */
    statics: Map<string, MethodInfo>;
    /** Параметры initium; null — своего initium нет, используется родительский. */
    constructorParams: Type[] | null;
    checkConstructor?: () => void;
}

export const NUM: Type = { k: 'num' };
export const STR: Type = { k: 'str' };
export const BOOL: Type = { k: 'bool' };
export const NULL: Type = { k: 'null' };
export const ANY: Type = { k: 'any' };
export const OBJECT: Type = { k: 'object' };
export const ANY_FN: Type = { k: 'fn', params: null, returns: ANY };

export const series = (element: Type): Type => ({ k: 'series', element });
export const instance = (cls: ClassInfo): Type => ({ k: 'instance', cls });

/** Поиск поля или метода genus с учётом родителей. */
export function findMember(cls: ClassInfo, name: string): { field: Type | undefined } | { method: MethodInfo } | null {
    for (let c: ClassInfo | null = cls; c; c = c.parent) {
        const method = c.methods.get(name);
        if (method) return { method };
        if (c.fields.has(name)) return { field: c.fields.get(name) };
    }
    return null;
}

export function findStatic(cls: ClassInfo, name: string): MethodInfo | null {
    for (let c: ClassInfo | null = cls; c; c = c.parent) {
        const method = c.statics.get(name);
        if (method) return method;
    }
    return null;
}

export function isSubclass(cls: ClassInfo, ancestor: ClassInfo): boolean {
    for (let c: ClassInfo | null = cls; c; c = c.parent) if (c === ancestor) return true;
    return false;
}

export function methodType(m: MethodInfo): Type {
    return { k: 'fn', params: m.params, returns: m.returns() };
}

// ---------- объединения ----------

/** Объединение без повторов; Quodvis поглощает всё, одиночный тип — сам по себе. */
export function union(types: readonly Type[]): Type {
    const flat: Type[] = [];
    for (const t of types) {
        for (const member of t.k === 'union' ? t.types : [t]) {
            if (member.k === 'any') return ANY;
            if (!flat.some(f => typeEquals(f, member))) flat.push(member);
        }
    }
    if (flat.length === 0) return ANY;
    return flat.length === 1 ? flat[0] : { k: 'union', types: flat };
}

export function typeEquals(a: Type, b: Type): boolean {
    if (a.k !== b.k) return false;
    switch (a.k) {
        case 'record': {
            const bf = (b as typeof a).fields;
            return a.fields.size === bf.size && [...a.fields].every(([k, t]) => bf.has(k) && typeEquals(t, bf.get(k) as Type));
        }
        case 'series':
            return typeEquals(a.element, (b as typeof a).element);
        case 'fn': {
            const bb = b as typeof a;
            if (!typeEquals(a.returns, bb.returns)) return false;
            if (a.params === null || bb.params === null) return a.params === bb.params;
            return a.params.length === bb.params.length && a.params.every((p, i) => typeEquals(p, (bb.params as Type[])[i]));
        }
        case 'instance':
        case 'class':
            return a.cls === (b as typeof a).cls;
        case 'union': {
            const bt = (b as typeof a).types;
            return a.types.length === bt.length && a.types.every(t => bt.some(u => typeEquals(t, u)));
        }
        default:
            return true;
    }
}

// ---------- совместимость ----------

/** Можно ли значение типа source положить туда, где ожидается target. */
export function assignable(source: Type, target: Type): boolean {
    if (source.k === 'any' || target.k === 'any') return true;
    if (source.k === 'union') return source.types.every(t => assignable(t, target));
    if (target.k === 'union') return target.types.some(t => assignable(source, t));
    switch (target.k) {
        case 'num': case 'str': case 'bool': case 'null':
            return source.k === target.k;
        case 'object':
            return source.k === 'object' || source.k === 'record' || source.k === 'instance';
        case 'record':
            // структурно: все требуемые поля есть и совместимы, лишние допустимы
            if (source.k === 'object') return true;
            if (source.k !== 'record') return false;
            return [...target.fields].every(([k, t]) => source.fields.has(k) && assignable(source.fields.get(k) as Type, t));
        case 'series':
            return source.k === 'series' && assignable(source.element, target.element);
        case 'fn': {
            if (source.k === 'class') return false;
            if (source.k !== 'fn') return false;
            if (target.params === null || source.params === null) return assignable(source.returns, target.returns);
            // функцию с меньшим числом параметров можно передать туда, где их передадут больше (как в JS)
            if (source.params.length > target.params.length) return false;
            const targetParams = target.params;
            return source.params.every((p, i) => assignable(targetParams[i], p)) && assignable(source.returns, target.returns);
        }
        case 'instance':
            return source.k === 'instance' && isSubclass(source.cls, target.cls);
        case 'class':
            return source.k === 'class' && isSubclass(source.cls, target.cls);
    }
}

/** Могут ли два типа иметь общее значение (иначе == всегда ложно, образец никогда не совпадёт). */
export function overlaps(a: Type, b: Type): boolean {
    if (a.k === 'any' || b.k === 'any') return true;
    if (a.k === 'union') return a.types.some(t => overlaps(t, b));
    if (b.k === 'union') return b.types.some(t => overlaps(a, t));
    const objectLike = (t: Type) => t.k === 'object' || t.k === 'record' || t.k === 'instance' || t.k === 'series' || t.k === 'fn' || t.k === 'class';
    if (objectLike(a) && objectLike(b)) return true;
    return a.k === b.k;
}

/** varia x = nihil — дальше туда явно положат что-то другое: тип не фиксируем. */
export function widenForVariable(t: Type): Type {
    return t.k === 'null' ? ANY : t;
}

// ---------- печать ----------

export function typeToString(t: Type): string {
    switch (t.k) {
        case 'num': return 'Numerus';
        case 'str': return 'Textus';
        case 'bool': return 'Logicum';
        case 'null': return 'Nihil';
        case 'any': return 'Quodvis';
        case 'object': return 'Res';
        case 'record': return `Res(${[...t.fields].map(([k, v]) => `${k}: ${typeToString(v)}`).join(', ')})`;
        case 'series': return `Series<${typeToString(t.element)}>`;
        case 'fn':
            return t.params === null ? 'Functio' : `Functio(${t.params.map(typeToString).join(', ')}): ${typeToString(t.returns)}`;
        case 'instance': return t.cls.name;
        case 'class': return `genus ${t.cls.name}`;
        case 'union': return t.types.map(typeToString).join(' | ');
    }
}
