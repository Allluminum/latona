// Ошибки типов: программа корректна по именам, но значения не того типа.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSource } from '../compiler.js';
import { CompileError } from '../diagnostics.js';

function errors(source: string): string[] {
    try {
        compileSource(source, { hoisting: false, debugTokens: false });
        return [];
    } catch (e) {
        if (!(e instanceof CompileError)) throw e;
        return e.diagnostics.map(d => `${d.loc?.line}:${d.loc?.col} ${d.message}`);
    }
}

test('инициализаторы и присваивания', () => {
    assert.deepEqual(errors('varia x: Numerus = "a"'), ["1:20 'x' объявлена как Numerus, а значение — Textus"]);
    assert.deepEqual(errors('varia x = 1\nx = "a"'), ["2:5 Нельзя присвоить Textus переменной 'x' типа Numerus"]);
    assert.deepEqual(errors('varia s = "a"\ns += 1'), []); // "a" + 1 — Textus
    assert.deepEqual(errors('varia n = 1\nn += "a"'), ["2:6 Нельзя присвоить Textus переменной 'n' типа Numerus"]);
    // varia x = nihil — тип не фиксируется
    assert.deepEqual(errors('varia x = nihil\nx = 1\nx = "a"'), []);
    assert.deepEqual(errors('varia x: Numerus | Nihil = nihil\nx = 2\nx = "a"'), ["3:5 Нельзя присвоить Textus переменной 'x' типа Numerus | Nihil"]);
});

test('операторы', () => {
    assert.deepEqual(errors('scribe("a" - 1)'), ["1:12 Оператор '-' ожидает Numerus, а слева Textus"]);
    assert.deepEqual(errors('scribe(verum + 1)'), ["1:14 Оператор '+' складывает числа или склеивает строки, а не Logicum и Numerus"]);
    assert.deepEqual(errors('scribe("a" < 1)'), ["1:12 Сравнение '<' возможно для двух Numerus или двух Textus, а не Textus и Numerus"]);
    assert.deepEqual(errors('scribe(1 == "1")'), ['1:10 Сравнение Numerus и Textus всегда ложно: == в Latona строгое']);
    assert.deepEqual(errors('scribe(-"a")'), ['1:8 Унарный минус ожидает Numerus, а не Textus']);
    assert.deepEqual(errors('scribe("a" + 1, "n: ${1}" + 2, Math.PI * 2)'), []);
});

test('вызовы: число и типы аргументов, результат', () => {
    assert.deepEqual(errors('functio f(a: Numerus) { reddo a }\nf("x")'), ["2:3 Аргумент 1 для 'f': ожидается Numerus, а передан Textus"]);
    assert.deepEqual(errors('functio f(a, b) { reddo a }\nf(1)'), ["2:2 Неверное число аргументов для 'f': ожидается 2, передано 1"]);
    assert.deepEqual(errors('functio f() { reddo "x" }\nconstans n: Numerus = f()'), ["2:23 'n' объявлена как Numerus, а значение — Textus"]);
    assert.deepEqual(errors('constans n = 5\nn()'), ['2:2 Значение типа Numerus нельзя вызвать']);
    // функции можно вызвать до объявления — вывод типа результата ленивый
    assert.deepEqual(errors('constans t: Textus = f()\nfunctio f() { reddo 1 }'), ["1:22 't' объявлена как Textus, а значение — Numerus"]);
    // рекурсия без аннотации: результат рекурсивного вызова — Quodvis
    assert.deepEqual(errors('functio fact(n) { reddo n <= 1 ? 1 : n * fact(n - 1) }\nscribe(fact(5) + 1)'), []);
});

test('reddo и тип результата', () => {
    assert.deepEqual(errors('functio f(): Numerus { reddo "x" }'), ['1:30 reddo: функция должна вернуть Numerus, а возвращает Textus']);
    assert.deepEqual(errors('functio f(): Numerus { scribe(1) }'), ["1:9 Функция 'f' должна вернуть Numerus, но в ней нет reddo"]);
    assert.deepEqual(errors('functio f(): Nihil { scribe(1) }'), []);
});

test('лямбды получают типы параметров из ожидаемого типа', () => {
    assert.deepEqual(errors('functio ap(f: Functio(Textus): Numerus) { reddo f("a") }\nap(s => s - 1)'),
        ["2:11 Оператор '-' ожидает Numerus, а слева Textus"]);
    assert.deepEqual(errors('constans f: Functio(Numerus): Numerus = x => "a"'),
        ["1:41 'f' объявлена как Functio(Numerus): Numerus, а значение — Functio(Numerus): Textus"]);
});

test('Series и Res', () => {
    assert.deepEqual(errors('constans l = crea Series(1, 2)\nscribe(l["a"])'), ['2:10 Индекс Series должен быть Numerus, а не Textus']);
    assert.deepEqual(errors('constans l: Series<Numerus> = crea Series(1, "a")'),
        ["1:31 'l' объявлена как Series<Numerus>, а значение — Series<Numerus | Textus>"]);
    assert.deepEqual(errors('pro (x ex 5) { }'), ['1:11 pro (x ex ...) перебирает Series или Textus, а не Numerus']);
    assert.deepEqual(errors('constans o = crea Res(a : 1)\nscribe(o.b)'), ["2:10 У объекта Res(a: Numerus) нет свойства 'b'"]);
    assert.deepEqual(errors('constans o = crea Res(a : 1)\nscribe(o.a - 1, o["a"])'), []);
    assert.deepEqual(errors('scribe(nihil.x)'), ["1:14 У nihil нет свойств (обращение к 'x')"]);
});

test('genus: поля, методы, конструктор, наследование', () => {
    const animal = 'genus A {\n  initium(n: Textus) { ipse.nomen = n }\n  dic(): Textus { reddo ipse.nomen }\n}\n';
    assert.deepEqual(errors(animal + 'scribe(crea A(1))'), ['5:15 Аргумент 1 для crea A: ожидается Textus, а передан Numerus']);
    assert.deepEqual(errors(animal + 'scribe(crea A("x").cauda)'), ["5:20 У A нет свойства 'cauda'"]);
    assert.deepEqual(errors(animal + 'constans a = crea A("x")\na.nomen = 5'), ['6:11 Нельзя присвоить Numerus свойству типа Textus']);
    assert.deepEqual(errors(animal + 'constans a: A = crea A("x")\nconstans n: Numerus = a.dic()'), ["6:23 'n' объявлена как Numerus, а значение — Textus"]);
    assert.deepEqual(errors(animal + 'genus B ex A { initium() { superior(5) } }'), ['5:37 Аргумент 1 для superior (initium A): ожидается Textus, а передан Numerus']);
    // наследник без initium получает конструктор родителя
    assert.deepEqual(errors(animal + 'genus B ex A { }\nscribe(crea B())'), ['6:8 Неверное число аргументов для crea B: ожидается 1, передано 0']);
    assert.deepEqual(errors(animal + 'genus B ex A { }\nconstans x: A = crea B("b")\nconstans y: B = crea A("a")'),
        ["7:17 'y' объявлена как B, а значение — A"]);
    assert.deepEqual(errors('constans n = 1\nscribe(n est n)'), ['2:10 Справа от est должен быть genus, а не Numerus']);
    assert.deepEqual(errors('varia x: Ignotus = 1'), ["1:10 Неизвестный тип 'Ignotus'"]);
});

test('elige: образцы, которые не могут совпасть, и типы связанных имён', () => {
    assert.deepEqual(errors('constans n = 1\nelige (n) { casus "a" => 1 }'), ['2:19 Образец Textus никогда не совпадёт со значением типа Numerus']);
    assert.deepEqual(errors('constans n = 1\nelige (n) { casus Series(a) => 1 }'), ['2:19 Образец Series(...) никогда не совпадёт со значением типа Numerus']);
    assert.deepEqual(errors('constans l = crea Series(1)\nelige (l) { casus Series(a, ...r) => a - r }'),
        ["2:40 Оператор '-' ожидает Numerus, а справа Series<Numerus>"]);
    assert.deepEqual(errors('genus A { initium() { ipse.x = 1 } }\nelige (crea A()) { casus A(y) => 1 }'),
        ["2:28 У A нет свойства 'y'"]);
});

test('сужение типов по условию', () => {
    const decl = 'varia x: Numerus | Nihil = nihil\n';
    assert.deepEqual(errors(decl + 'scribe(x + 1)'), ["2:10 Оператор '+' складывает числа или склеивает строки, а не Numerus | Nihil и Numerus"]);
    assert.deepEqual(errors(decl + 'si (x != nihil) { scribe(x + 1) }'), []);
    assert.deepEqual(errors(decl + 'si (x == nihil) { scribe(0) } alias { scribe(x - 1) }'), []);
    assert.deepEqual(errors(decl + 'si (!(x == nihil)) { scribe(x - 1) }'), []);
    assert.deepEqual(errors(decl + 'scribe(x != nihil && x > 1, x == nihil || x > 0, x == nihil ? 0 : x - 1)'), []);
    assert.deepEqual(errors(decl + 'dum (x != nihil) { x = x > 0 ? x - 1 : nihil }'), []);
    // присваивание внутри суженной ветки проверяется по объявленному типу
    assert.deepEqual(errors(decl + 'si (x != nihil) { x = nihil }'), []);
    assert.deepEqual(errors(decl + 'si (x == nihil) { scribe(x.a) }'), ["2:28 У nihil нет свойств (обращение к 'a')"]);
    assert.deepEqual(errors('genus A { initium() { ipse.v = 1 } }\nconstans q: Quodvis = 1\nsi (q est A) { scribe(q.v - 1, q.w) }'),
        ["3:34 У A нет свойства 'w'"]);
});

test('типичный код без аннотаций не даёт ложных ошибок', () => {
    for (const source of [
        'varia a = crea Series()\na.push(1)\nscribe(a[0] + 1)',
        'varia o = crea Res()\no.x = 1\nscribe(o.x)',
        'constans d = crea Res(a : 1)\nconstans k = "a"\nscribe(d[k])',
        'functio f(x) { si (x) { reddo 1 } reddo "a" }\nscribe(f(1) + 1)',
        'functio f() { scribe(1) }\nvaria x = f()\nx = 2',
        'scribe("abc".toUpperCase().length + 1, (3.14159).toFixed(2), JSON.stringify(crea Res(a : 1)))',
        'constans l = crea Series(crea Res(a : 1), crea Res(b : 2))\npro (x ex l) { scribe(x.a) }',
        'varia primus = nihil\nprimus = "x"\nprimus = 2',
    ]) {
        assert.deepEqual(errors(source), [], source);
    }
});

test('communis: вызов на genus, ipse — сам genus', () => {
    const cls = 'genus A {\n  initium(n: Numerus) { ipse.n = n }\n  communis ab(n: Numerus): A { reddo crea A(n) }\n}\n';
    assert.deepEqual(errors(cls + 'scribe(A.ab(1).n - 1)'), []);
    assert.deepEqual(errors(cls + 'A.ab("x")'), ["5:6 Аргумент 1 для 'ab': ожидается Numerus, а передан Textus"]);
    assert.deepEqual(errors(cls + 'A.nullus()'), ["5:3 У genus A нет метода communis 'nullus'"]);
    // communis-метод не виден у экземпляра, обычный — у genus
    assert.deepEqual(errors(cls + 'crea A(1).ab(2)'), ["5:11 У A нет свойства 'ab'"]);
    assert.deepEqual(errors(cls + 'genus B ex A { }\nconstans b: B = B.ab(1)'), ["6:17 'b' объявлена как B, а значение — A"]);
    assert.deepEqual(errors('genus A { communis f(): Numerus { reddo ipse.g() } communis g() { reddo "x" } }'),
        ['1:41 reddo: функция должна вернуть Numerus, а возвращает Textus']);
});

test('методы Series: колбэки получают тип элемента, результат зависит от колбэка', () => {
    const l = 'constans l = crea Series(1, 2)\n';
    assert.deepEqual(errors(l + 'constans d: Series<Numerus> = l.map(x => x * 2).filter(x => x > 2)'), []);
    assert.deepEqual(errors(l + 'constans d: Series<Textus> = l.map(x => x * 2)'), ["2:30 'd' объявлена как Series<Textus>, а значение — Series<Numerus>"]);
    assert.deepEqual(errors(l + 'scribe(l.map(x => x - "a"))'), ["2:21 Оператор '-' ожидает Numerus, а справа Textus"]);
    assert.deepEqual(errors(l + 'l.push("x")'), ["2:8 Аргумент 1 для 'push': ожидается Numerus, а передан Textus"]);
    assert.deepEqual(errors(l + 'scribe(l.sort((a, b) => a > b))'),
        ["2:15 Аргумент 1 для 'sort': ожидается Functio(Numerus, Numerus): Numerus, а передан Functio(Numerus, Numerus): Logicum"]);
    assert.deepEqual(errors(l + 'scribe(l.sort((a, b) => a - b), l.sort(), l.join(), l.join("-").length)'), []);
    // reduce: аккумулятор — тип начального значения, без него — тип элемента
    assert.deepEqual(errors(l + 'constans s: Textus = l.reduce((a, b) => a + b, 0)'), ["2:22 's' объявлена как Textus, а значение — Numerus"]);
    assert.deepEqual(errors(l + 'scribe(l.reduce((a, b) => a + b), l.reduce((acc, x) => acc + x, ""))'), []);
    // find может не найти: без проверки на nihil результат не число
    assert.deepEqual(errors(l + 'constans f = l.find(x => x > 0)\nscribe(f + 1)'),
        ["3:10 Оператор '+' складывает числа или склеивает строки, а не Numerus | Nihil и Numerus"]);
    assert.deepEqual(errors(l + 'constans f = l.find(x => x > 0)\nsi (f != nihil) { scribe(f + 1) }'), []);
});

test('методы Textus и Numerus, Math', () => {
    assert.deepEqual(errors('constans n: Numerus = "a,b".split(",").map(s => s.length).reduce((a, b) => a + b, 0)'), []);
    assert.deepEqual(errors('scribe("abc".slice(1, 2, 3))'), ["1:19 Неверное число аргументов для 'slice': ожидается от 0 до 2, передано 3"]);
    assert.deepEqual(errors('constans s: Numerus = (3.14).toFixed(1)'), ["1:24 's' объявлена как Numerus, а значение — Textus"]);
    assert.deepEqual(errors('scribe(Math.max(1, 2, 3) + Math.sqrt(4) + Math.PI)'), []);
    assert.deepEqual(errors('scribe(Math.floor("x"))'), ["1:19 Аргумент 1 для 'floor': ожидается Numerus, а передан Textus"]);
    assert.deepEqual(errors('scribe(Math.max())'), []);
    // своё имя Math и неописанные методы — Quodvis
    assert.deepEqual(errors('varia Math = crea Res(floor : 1)\nscribe(Math.floor)'), []);
    assert.deepEqual(errors('scribe(Math.clz32(1), "a".normalize(), crea Series(1).flat())'), []);
});

test('elige сужает тип субъекта и исключает пойманное из следующих веток', () => {
    const x = 'constans x: Numerus | Nihil = 1\n';
    assert.deepEqual(errors(x + 'scribe(elige (x) { casus nihil => 0, casus n => n + 1 })'), []);
    assert.deepEqual(errors(x + 'scribe(elige (x) { casus n => n + 1 })'),
        ["2:33 Оператор '+' складывает числа или склеивает строки, а не Numerus | Nihil и Numerus"]);
    // ветка с условием si ничего не исключает
    assert.deepEqual(errors(x + 'scribe(elige (x) { casus nihil si verum => 0, casus n => n + 1 })'),
        ["2:60 Оператор '+' складывает числа или склеивает строки, а не Numerus | Nihil и Numerus"]);
    const cls = 'genus F { initium() { } }\ngenus C ex F { initium(r: Numerus) { superior()\nipse.r = r } }\n'
        + 'genus Q ex F { initium(a: Numerus) { superior()\nipse.a = a } }\n';
    // в ветке субъект — экземпляр образца; после C() остаётся только Q
    assert.deepEqual(errors(cls + 'functio f(s: C | Q): Numerus { reddo elige (s) { casus C() => s.r, casus _ => s.a } }'), []);
    assert.deepEqual(errors(cls + 'functio f(s: C | Q | Nihil): Numerus { elige (s) { casus nihil => { reddo 0 } casus Q(a) => { reddo a + s.a } casus y => { reddo y.r } } }'), []);
    // из базового F подкласс не вычесть
    assert.deepEqual(errors(cls + 'functio f(s: F): Numerus { reddo elige (s) { casus C() => s.r, casus _ => s.a } }'), ["6:77 У F нет свойства 'a'"]);
    // уже пойманное не совпадёт ещё раз
    assert.deepEqual(errors(x + 'elige (x) { casus nihil => 0, casus nihil => 1, casus _ => 2 }'),
        ['2:37 Образец Nihil никогда не совпадёт со значением типа Numerus']);
});

test('filter с условием-лямбдой сужает тип элемента', () => {
    const l = 'constans l: Series<Numerus | Nihil> = crea Series(1, nihil)\n';
    assert.deepEqual(errors(l + 'constans d: Series<Numerus> = l.filter(x => x != nihil)'), []);
    assert.deepEqual(errors(l + 'constans d: Series<Numerus> = l.filter(x => verum)'),
        ["2:31 'd' объявлена как Series<Numerus>, а значение — Series<Numerus | Nihil>"]);
    assert.deepEqual(errors('genus A { }\nconstans l: Series<Quodvis> = crea Series(1)\nconstans d: Series<A> = l.filter(x => x est A)'), []);
});

test('_ в образце genus/Res — «что угодно», а не свойство', () => {
    const cls = 'genus C { initium() { ipse.r = 1 } }\n';
    assert.deepEqual(errors(cls + 'scribe(elige (crea C()) { casus C(_) => 1, casus _ => 0 })'), []);
    assert.deepEqual(errors(cls + 'scribe(elige (crea C()) { casus C(_, r) => r - 1, casus _ => 0 })'), []);
    // свойство с именем _ — явно через двоеточие
    assert.deepEqual(errors(cls + 'scribe(elige (crea C()) { casus C(_ : x) => 1, casus _ => 0 })'), ["2:39 У C нет свойства '_'"]);
});

test('свойства значения-объединения', () => {
    const cls = 'genus C { initium() { ipse.r = 1\nipse.nomen = "c" } }\ngenus Q { initium() { ipse.a = "x"\nipse.nomen = "q" } }\n';
    assert.deepEqual(errors(cls + 'functio f(s: C | Q): Textus { reddo s.nomen }'), []);
    assert.deepEqual(errors(cls + 'functio f(s: C | Q): Numerus { reddo s.nomen }'),
        ['5:38 reddo: функция должна вернуть Numerus, а возвращает Textus']);
    assert.deepEqual(errors(cls + 'functio f(s: C | Q) { reddo s.r }'), ["5:31 Не у всех вариантов C | Q есть свойство 'r': нет у Q"]);
    assert.deepEqual(errors(cls + 'functio f(s: C | Nihil) { reddo s.r }'),
        ["5:35 Значение может быть nihil (тип C | Nihil): проверь != nihil перед обращением к 'r'"]);
    assert.deepEqual(errors(cls + 'functio f(s: C | Nihil) { si (s != nihil) { reddo s.r } reddo 0 }'), []);
    assert.deepEqual(errors('constans f = crea Series(crea Res(a : 1)).find(x => verum)\nscribe(f.a)'),
        ["2:10 Значение может быть nihil (тип Res(a: Numerus) | Nihil): проверь != nihil перед обращением к 'a'"]);
});

/** Ожидаемая ошибка неполного elige — в позиции ключевого слова elige. */
function missing(source: string, what: string): string[] {
    const before = source.slice(0, source.indexOf('elige')).split('\n');
    return [`${before.length}:${before[before.length - 1].length + 1} elige разбирает не все случаи: нет ветки для ${what} (добавь casus или casus _)`];
}

test('полнота elige', () => {
    const cls = 'genus F { }\ngenus C ex F { }\ngenus Q ex F { }\n';
    // выражение: все варианты разобраны — без casus _
    assert.deepEqual(errors(cls + 'functio f(s: C | Q | Nihil): Numerus { reddo elige (s) { casus C() => 1, casus Q() => 2, casus nihil => 0 } }'), []);
    assert.deepEqual(errors(cls + 'functio f(s: C | Q): Numerus { reddo elige (s) { casus C() => 1 } }'), missing(cls + 'functio f(s: C | Q): Numerus { reddo elige (s) { casus C() => 1 } }', 'Q'));
    // ветка с условием и образец с уточнением не покрывают вариант целиком
    assert.deepEqual(errors(cls + 'functio f(s: C | Q, b: Logicum): Numerus { reddo elige (s) { casus C() si b => 1, casus Q() => 2 } }'), missing(cls + 'functio f(s: C | Q, b: Logicum): Numerus { reddo elige (s) { casus C() si b => 1, casus Q() => 2 } }', 'C'));
    // наследник не исчерпывает базовый genus: crea F() тоже F
    assert.deepEqual(errors(cls + 'functio f(s: F): Numerus { reddo elige (s) { casus C() => 1, casus Q() => 2 } }'), missing(cls + 'functio f(s: F): Numerus { reddo elige (s) { casus C() => 1, casus Q() => 2 } }', 'F'));
    assert.deepEqual(errors(cls + 'functio f(s: F): Numerus { reddo elige (s) { casus F() => 1 } }'), []);
    // Logicum: verum и falsum вместе; Res() и Series(...r) — любые объект и массив
    assert.deepEqual(errors('functio f(b: Logicum): Numerus { reddo elige (b) { casus verum => 1, casus falsum => 0 } }'), []);
    assert.deepEqual(errors('functio f(b: Logicum): Numerus { reddo elige (b) { casus verum => 1 } }'), missing('functio f(b: Logicum): Numerus { reddo elige (b) { casus verum => 1 } }', 'Logicum'));
    assert.deepEqual(errors('functio f(x: Series<Numerus> | Res | Nihil) { elige (x) { casus Series(...r) => scribe(r) casus Res() => scribe(1) casus nihil => scribe(0) } }'), []);
    // числа литералами не исчерпать; инструкция по открытому типу (Numerus) может разбирать не всё
    assert.deepEqual(errors('functio f(n: Numerus): Textus { reddo elige (n) { casus 0 => "nulla" } }'), missing('functio f(n: Numerus): Textus { reddo elige (n) { casus 0 => "nulla" } }', 'Numerus'));
    assert.deepEqual(errors('functio f(n: Numerus) { elige (n) { casus 0 => scribe("nulla") } }'), []);
    // инструкция по закрытому типу (genus, nihil) — забытый вариант ошибка
    assert.deepEqual(errors(cls + 'functio f(s: C | Nihil) { elige (s) { casus C() => scribe(1) } }'), missing(cls + 'functio f(s: C | Nihil) { elige (s) { casus C() => scribe(1) } }', 'Nihil'));
    // тип неизвестен (Quodvis) — проверить нельзя
    assert.deepEqual(errors('functio f(x) { reddo elige (x) { casus 1 => 1 } }'), []);
});
