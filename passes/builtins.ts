// builtins.ts — типы методов JS, которыми пользуются из Latona: Series (массивы), Textus (строки),
// Numerus (числа) и Math.
//
// Сигнатура задаёт ожидаемые типы аргументов (отсюда лямбда в map получает тип элемента),
// минимальное число аргументов, тип «хвоста» (push(...x)) и тип результата, который может
// зависеть от аргументов (map → Series<результат колбэка>).
// Чего нет в таблице — Quodvis, как и раньше: ложных ошибок на редких методах не будет.
import { ANY, BOOL, NULL, NUM, STR, series, union, widenForVariable, type Type } from './types.js';

export interface BuiltinMethod {
    params: Type[];
    /** Сколько аргументов обязательно (по умолчанию — все params). */
    min?: number;
    /** Тип каждого аргумента сверх params; без rest лишние аргументы — ошибка. */
    rest?: Type;
    returns: (args: readonly Type[]) => Type;
}

/** Тип аргумента i, вычисленный заранее (нужен reduce: тип аккумулятора — тип начального значения). */
export type ArgPeek = (i: number) => Type | undefined;

const fn = (params: Type[], returns: Type): Type => ({ k: 'fn', params, returns });
const always = (t: Type) => () => t;
const resultOf = (t: Type | undefined): Type => (t?.k === 'fn' ? t.returns : ANY);

function seriesMethod(el: Type, name: string, peek: ArgPeek): BuiltinMethod | null {
    const self = series(el);
    // колбэк получает (элемент, индекс, весь Series), как в JS
    const callback = (returns: Type) => fn([el, NUM, self], returns);
    switch (name) {
        case 'push': case 'unshift':
            return { params: [], rest: el, returns: always(NUM) };
        case 'pop': case 'shift':
            return { params: [], returns: always(el) };
        case 'at':
            return { params: [NUM], returns: always(el) };
        case 'map':
            return { params: [callback(ANY)], returns: ([f]) => series(resultOf(f)) };
        case 'flatMap':
            return { params: [callback(ANY)], returns: ([f]) => { const r = resultOf(f); return series(r.k === 'series' ? r.element : r); } };
        case 'filter':
            return { params: [callback(ANY)], returns: always(self) };
        case 'forEach':
            return { params: [callback(ANY)], returns: always(NULL) };
        case 'some': case 'every':
            return { params: [callback(ANY)], returns: always(BOOL) };
        case 'find': case 'findLast':
            return { params: [callback(ANY)], returns: always(union([el, NULL])) };
        case 'findIndex': case 'findLastIndex':
            return { params: [callback(ANY)], returns: always(NUM) };
        case 'reduce': {
            // с начальным значением аккумулятор — его тип, без него — тип элемента
            const init = peek(1);
            const acc = init ? widenForVariable(init) : el;
            return { params: [fn([acc, el, NUM, self], acc), acc], min: 1, returns: always(acc) };
        }
        case 'indexOf': case 'lastIndexOf':
            return { params: [el, NUM], min: 1, returns: always(NUM) };
        case 'includes':
            return { params: [el, NUM], min: 1, returns: always(BOOL) };
        case 'join':
            return { params: [STR], min: 0, returns: always(STR) };
        case 'slice':
            return { params: [NUM, NUM], min: 0, returns: always(self) };
        case 'splice':
            return { params: [NUM, NUM], min: 1, rest: el, returns: always(self) };
        case 'concat':
            return { params: [], rest: ANY, returns: always(self) };
        case 'reverse':
            return { params: [], returns: always(self) };
        case 'sort':
            // компаратор обязан вернуть число: (a, b) => a > b — частая ошибка
            return { params: [fn([el, el], NUM)], min: 0, returns: always(self) };
        case 'toString':
            return { params: [], returns: always(STR) };
        default:
            return null;
    }
}

function textMethod(name: string): BuiltinMethod | null {
    switch (name) {
        case 'toUpperCase': case 'toLowerCase': case 'trim': case 'trimStart': case 'trimEnd': case 'toString':
            return { params: [], returns: always(STR) };
        case 'split':
            return { params: [STR, NUM], min: 0, returns: always(series(STR)) };
        case 'includes': case 'startsWith': case 'endsWith':
            return { params: [STR, NUM], min: 1, returns: always(BOOL) };
        case 'indexOf': case 'lastIndexOf':
            return { params: [STR, NUM], min: 1, returns: always(NUM) };
        case 'slice': case 'substring':
            return { params: [NUM, NUM], min: 0, returns: always(STR) };
        case 'charAt': case 'at':
            return { params: [NUM], returns: always(STR) };
        case 'charCodeAt': case 'codePointAt':
            return { params: [NUM], returns: always(NUM) };
        case 'repeat':
            return { params: [NUM], returns: always(STR) };
        case 'padStart': case 'padEnd':
            return { params: [NUM, STR], min: 1, returns: always(STR) };
        case 'replace': case 'replaceAll':
            // образец может быть RegExp из JS, замена — функцией
            return { params: [ANY, ANY], returns: always(STR) };
        case 'concat':
            return { params: [], rest: ANY, returns: always(STR) };
        default:
            return null;
    }
}

function numberMethod(name: string): BuiltinMethod | null {
    switch (name) {
        case 'toFixed': case 'toPrecision': case 'toString':
            return { params: [NUM], min: 0, returns: always(STR) };
        default:
            return null;
    }
}

/** Метод значения типа self или null, если он не описан (тогда — Quodvis). */
export function builtinMethod(self: Type, name: string, peek: ArgPeek): BuiltinMethod | null {
    switch (self.k) {
        case 'series': return seriesMethod(self.element, name, peek);
        case 'str': return textMethod(name);
        case 'num': return numberMethod(name);
        default: return null;
    }
}

const NUM_TO_NUM: BuiltinMethod = { params: [NUM], returns: always(NUM) };

/** Math.x — если имя Math не переопределено в программе. */
export function mathMember(name: string): { value: Type } | { method: BuiltinMethod } | null {
    switch (name) {
        case 'PI': case 'E': case 'LN2': case 'LN10': case 'SQRT2':
            return { value: NUM };
        case 'abs': case 'sqrt': case 'cbrt': case 'floor': case 'ceil': case 'round': case 'trunc': case 'sign':
        case 'log': case 'log2': case 'log10': case 'exp': case 'sin': case 'cos': case 'tan': case 'asin': case 'acos': case 'atan':
            return { method: NUM_TO_NUM };
        case 'pow': case 'atan2':
            return { method: { params: [NUM, NUM], returns: always(NUM) } };
        case 'max': case 'min': case 'hypot':
            return { method: { params: [], rest: NUM, returns: always(NUM) } };
        case 'random':
            return { method: { params: [], returns: always(NUM) } };
        default:
            return null;
    }
}

/** Тип метода без вызова (const f = l.map) — сигнатура без зависимости от аргументов. */
export function methodValueType(m: BuiltinMethod): Type {
    return { k: 'fn', params: m.rest || (m.min !== undefined && m.min < m.params.length) ? null : m.params, returns: m.returns([]) };
}
