// Семантические ошибки: программа синтаксически верна, но использует имена неправильно.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSource } from '../compiler.js';
import { CompileError } from '../diagnostics.js';

function diagnostics(source: string, hoisting = false): string[] {
    try {
        compileSource(source, { hoisting, debugTokens: false });
        return [];
    } catch (e) {
        if (!(e instanceof CompileError)) throw e;
        return e.diagnostics.map(d => `${d.loc?.line}:${d.loc?.col} ${d.message}`);
    }
}

test('неизвестное имя', () => {
    assert.deepEqual(diagnostics('varia x = 1\nscribe(y)'), ["2:8 Неизвестное имя 'y'"]);
});

test('try/catch из JS — не конструкция Latona', () => {
    assert.deepEqual(diagnostics('try {\n  scribe(1)\n}'), ["1:1 Неизвестное имя 'try'"]);
});

test('присваивание без объявления', () => {
    assert.deepEqual(diagnostics('undeclared = 42'), ["1:1 Присваивание необъявленному имени 'undeclared': объяви его через varia"]);
});

test('присваивание константе и функции', () => {
    assert.deepEqual(diagnostics('constans c = 1\nc = 2\nfunctio f() { reddo 1 }\nf = 3'), [
        "2:1 Нельзя присвоить значение 'c': это константа",
        "4:1 Нельзя присвоить значение 'f': это функция",
    ]);
});

test('использование до объявления в той же функции', () => {
    assert.deepEqual(diagnostics('scribe(x)\nvaria x = 1'), ["1:8 'x' используется до объявления"]);
    assert.deepEqual(diagnostics('varia x = x + 1'), ["1:11 'x' используется до объявления"]);
});

test('из вложенной функции раньше объявления обращаться можно', () => {
    assert.deepEqual(diagnostics('functio f() { reddo later }\nvaria later = 1\nscribe(f())'), []);
});

test('функции видны во всём блоке (как в JS)', () => {
    assert.deepEqual(diagnostics('scribe(f())\nfunctio f() { reddo 1 }'), []);
});

test('блочная область видимости', () => {
    assert.deepEqual(diagnostics('si (verum) { varia inner = 1 }\nscribe(inner)'), ["2:8 Неизвестное имя 'inner'"]);
    assert.deepEqual(diagnostics('pro (varia i = 0; i < 1; i = i + 1) { }\nscribe(i)'), ["2:8 Неизвестное имя 'i'"]);
});

test('затенение во вложенном блоке разрешено', () => {
    assert.deepEqual(diagnostics('varia x = 1\n{ varia x = 2\n scribe(x) }'), []);
});

test('повторное объявление', () => {
    assert.deepEqual(diagnostics('varia x = 1\nconstans x = 2'), ["2:10 'x' уже объявлено в этой области"]);
    assert.deepEqual(diagnostics('functio f(a, a) { reddo a }'), ["1:14 'a' уже объявлено в этой области"]);
    assert.deepEqual(diagnostics('functio f(a) { varia a = 1\nreddo a }'), ["1:22 'a' уже объявлено в этой области"]);
});

test('reddo вне функции', () => {
    assert.deepEqual(diagnostics('reddo 1'), ['1:1 reddo можно использовать только внутри functio']);
});

test('зарезервированные слова JS', () => {
    assert.deepEqual(diagnostics('varia class = 1'), ["1:7 Имя 'class' зарезервировано в JavaScript, выбери другое"]);
    assert.deepEqual(diagnostics('varia console = 1'), ["1:7 Имя 'console' зарезервировано в JavaScript, выбери другое"]);
});

test('встроенные имена JS доступны, но не присваиваются', () => {
    assert.deepEqual(diagnostics('scribe(Math.max(1, 2), JSON.stringify(nihil))'), []);
    assert.deepEqual(diagnostics('Math = 1'), ["1:1 Нельзя присвоить встроенному имени 'Math'"]);
});

test('имена свойств — не переменные', () => {
    assert.deepEqual(diagnostics('constans o: Res = crea Res(a : 1)\nscribe(o.a, o.missing)'), []);
});

test('все ошибки сообщаются сразу, по порядку', () => {
    assert.deepEqual(diagnostics('scribe(a)\nscribe(b)\nreddo 1'), [
        "1:8 Неизвестное имя 'a'",
        "2:8 Неизвестное имя 'b'",
        '3:1 reddo можно использовать только внутри functio',
    ]);
});

test('с хоистингом varia можно использовать до объявления', () => {
    assert.deepEqual(diagnostics('scribe(x)\nvaria x = 1', true), []);
});

test('с хоистингом constans с динамическим инициализатором остаётся на месте', () => {
    assert.deepEqual(diagnostics('scribe(b)\nvaria a = 1\nconstans b = a + 1', true), ["1:8 'b' используется до объявления"]);
});

test('frange/perge вне цикла', () => {
    assert.deepEqual(diagnostics('frange'), ['1:1 frange можно использовать только внутри цикла (dum, pro)']);
    // граница функции сбрасывает контекст цикла
    assert.deepEqual(diagnostics('dum (verum) {\n  functio f() { perge }\n  frange\n}'), ['2:17 perge можно использовать только внутри цикла (dum, pro)']);
});

test('переменная pro-ex и параметр cape видны только внутри', () => {
    assert.deepEqual(diagnostics('pro (x ex crea Series(1)) { scribe(x) }\nscribe(x)'), ["2:8 Неизвестное имя 'x'"]);
    assert.deepEqual(diagnostics('conare { iace 1 } cape (e) { scribe(e) }\nscribe(e)'), ["2:8 Неизвестное имя 'e'"]);
});

test('составное присваивание: константы и необъявленные имена', () => {
    assert.deepEqual(diagnostics('constans c = 1\nc += 1\nu += 1'), [
        "2:1 Нельзя присвоить значение 'c': это константа",
        "3:1 Присваивание необъявленному имени 'u': объяви его через varia",
    ]);
});

test('лямбды и functio-выражения: параметры и имя видны только внутри', () => {
    assert.deepEqual(diagnostics('constans f = (a, b) => a + b\nscribe(a)'), ["2:8 Неизвестное имя 'a'"]);
    assert.deepEqual(diagnostics('constans f = functio g() { reddo g }\nscribe(g)'), ["2:8 Неизвестное имя 'g'"]);
    assert.deepEqual(diagnostics('constans f = x => { reddo x }'), []);
    assert.deepEqual(diagnostics('constans f = (a, a) => a'), ["1:18 'a' уже объявлено в этой области"]);
});

test('лямбда может ссылаться на константу, которой её присваивают (вызов будет позже)', () => {
    assert.deepEqual(diagnostics('constans fib = n => n < 2 ? n : fib(n - 1) + fib(n - 2)\nscribe(fib(10))'), []);
});

test('ipse — только в методах и лямбдах внутри них', () => {
    assert.deepEqual(diagnostics('scribe(ipse)'), ['1:8 ipse можно использовать только в методах genus (и в лямбдах внутри них)']);
    assert.deepEqual(diagnostics('genus A { m() { reddo functio () { reddo ipse } } }'),
        ['1:42 ipse можно использовать только в методах genus (и в лямбдах внутри них)']);
    assert.deepEqual(diagnostics('genus A { m() { reddo () => ipse } }'), []);
});

test('superior и initium наследника', () => {
    assert.deepEqual(diagnostics('genus A { m() { reddo superior.m() } }'),
        ['1:23 superior можно использовать только в методах genus-наследника (genus A ex B)']);
    assert.deepEqual(diagnostics('genus A {}\ngenus B ex A { m() { superior() } }'),
        ['2:22 superior(...) можно вызвать только в initium; в методе — superior.methodus(...)']);
    assert.deepEqual(diagnostics('genus A {}\ngenus B ex A { initium() { ipse.x = 1 } }'),
        ['2:16 initium наследника должен вызвать superior(...) — конструктор genus A']);
});

test('genus: дубликаты методов, constructor, встроенные имена, TDZ, присваивание', () => {
    assert.deepEqual(diagnostics('genus A { m() { } m() { } }'), ["1:19 Метод 'm' уже объявлен в genus A"]);
    assert.deepEqual(diagnostics('genus A { constructor() { } }'), ['1:11 Конструктор в genus называется initium, а не constructor']);
    assert.deepEqual(diagnostics('genus Res { }'), ["1:7 Имя 'Res' занято встроенным crea Res(...), выбери другое"]);
    assert.deepEqual(diagnostics('scribe(crea A())\ngenus A { }'), ["1:13 'A' используется до объявления"]);
    assert.deepEqual(diagnostics('genus A { }\nA = 1'), ["2:1 Нельзя присвоить значение 'A': это genus"]);
});

test('crea и наследование требуют genus, а не функцию', () => {
    assert.deepEqual(diagnostics('functio f() { }\nscribe(crea f())'), ["2:13 crea ожидает genus, а 'f' — функция"]);
    assert.deepEqual(diagnostics('functio f() { }\ngenus A ex f { }'), ["2:12 'f' — функция, наследовать можно только от genus"]);
});

test('elige: имена из образца видны только в своей ветке', () => {
    assert.deepEqual(diagnostics('elige (1) { casus n => scribe(n) }\nscribe(n)'), ["2:8 Неизвестное имя 'n'"]);
    assert.deepEqual(diagnostics('elige (1) { casus Series(a, a) => 1 }'), ["1:29 'a' уже объявлено в этой области"]);
    assert.deepEqual(diagnostics('elige (1) { casus n si n > 0 => n, casus m => m }'), []);
});

test('elige: недостижимые ветки', () => {
    assert.deepEqual(diagnostics('elige (1) { casus _ => 1\n casus 2 => 2 }'), ['2:2 Ветка никогда не выполнится: выше есть casus, который подходит под любое значение']);
    // с условием — ветка не «ловит всё»
    assert.deepEqual(diagnostics('elige (1) { casus n si n > 0 => 1\n casus 2 => 2 }'), []);
});

test('elige: имена в альтернативах и классы в образцах', () => {
    assert.deepEqual(diagnostics('elige (1) { casus 1 | n => n }'),
        ['1:23 В альтернативах (|) нельзя связывать имена — непонятно, какое значение они получат; используй _']);
    assert.deepEqual(diagnostics('elige (1) { casus Ignotus() => 1 }'), ["1:19 Неизвестное имя 'Ignotus'"]);
    assert.deepEqual(diagnostics('functio f() { }\nelige (1) { casus f() => 1 }'), ["2:19 В образце ожидается genus, а 'f' — функция"]);
});

test('communis: дубликаты и initium', () => {
    assert.deepEqual(diagnostics('genus A { communis f() { } f() { } }'), []);
    assert.deepEqual(diagnostics('genus A { communis f() { } communis f() { } }'), ["1:37 Метод communis 'f' уже объявлен в genus A"]);
    assert.deepEqual(diagnostics('genus A { communis initium() { } }'), ['1:20 initium не может быть communis']);
});
