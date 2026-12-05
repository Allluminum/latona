// Невалидный исходник должен давать ошибку компиляции с позицией,
// а не «успешную» компиляцию в сломанный JS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSource } from '../compiler.js';
import { CompileError, formatDiagnostic } from '../diagnostics.js';

const cases: Array<[string, string, RegExp]> = [
    ['незакрытая строка', 'scribe("abc', /Не закрытая строка.*строка 1, столбец 8/],
    ['перевод строки внутри строки', 'scribe("ab\ncd")', /Не закрытая строка.*строка 1, столбец 8/],
    ['неизвестная escape-последовательность', 'scribe("a\\qb")', /escape-последовательность '\\q'.*строка 1, столбец 10/],
    ['неполная \\u', 'scribe("\\u12")', /escape-последовательность.*строка 1, столбец 9/],
    ['неизвестный символ', 'varia x = 1\nvaria y = @', /Неизвестный символ '@'.*строка 2, столбец 11/],
    ['присваивание литералу', '1 = 2', /Нельзя присвоить.*строка 1, столбец 3/],
    ['присваивание вызову', 'f() = 2', /Нельзя присвоить/],
    ['неизвестный класс в crea', 'varia o = crea Foo(1)', /Неизвестное имя 'Foo'.*строка 1, столбец 16/],
    ['superior без вызова и точки', 'genus A ex B { m() { reddo superior } }', /superior можно только вызвать/],
    ['мусор в теле genus', 'genus A { varia x = 1 }', /В теле genus ожидался метод/],
    ['незакрытый блок', 'si (verum) {\n  scribe(1)\n', /Блок не закрыт.*строка 1, столбец 12/],
    ['объявление без инициализатора', 'varia x\nscribe(x)', /должно иметь инициализатор.*строка 2, столбец 1/],
    ['лишняя скобка', 'scribe(1))', /Ожидалось выражение, а встретилось '\)'.*строка 1, столбец 10/],
    ['ожидалась скобка', 'si verum { }', /Ожидалось '\(', а встретилось ключевое слово 'verum'/],
    ['conare без cape и denique', 'conare { scribe(1) }\nscribe(2)', /нужен cape или denique.*строка 2, столбец 1/],
    ['cape без conare', 'cape (e) { }', /'cape' без conare/],
    ['alias без si', 'alias { }', /'alias' без si/],
    ['тернарный без :', 'scribe(verum ? 1)', /Ожидалось ':', а встретилось '\)'/],
    ['+= к литералу', '1 += 2', /слева от '\+=' должно быть имя/],
    ['лямбда без тела', 'constans f = x =>', /Ожидалось выражение, а встретилось конец файла/],
    ['после точки не имя', 'scribe(o.(1))', /После '\.' ожидалось имя свойства/],
    ['ошибка внутри ${} — позиция в файле', 'varia a = 1\nscribe("x ${a + } y")', /Ожидалось выражение, а встретилось конец подстановки '}'.*строка 2, столбец 17/],
    ['неизвестное имя внутри ${}', 'scribe("${nomen}")', /Неизвестное имя 'nomen'.*строка 1, столбец 11/],
    ['незакрытая подстановка', 'scribe("a ${b")', /Не закрыта подстановка.*строка 1, столбец 11/],
    ['пустая подстановка', 'scribe("${ }")', /Пустая подстановка.*строка 1, столбец 11/],
    ['лишнее в подстановке', 'scribe("${1 2}")', /Лишнее в подстановке/],
    ['for без ; после init', 'pro (varia i = 0 i < 3; i = i + 1) { }', /Ожидалось ';'/],
];

for (const [name, source, message] of cases) {
    test(name, () => {
        assert.throws(() => compileSource(source, { hoisting: false, debugTokens: false }), message);
    });
}

test('ошибка — CompileError с позицией, полная форма показывает строку исходника', () => {
    const source = 'varia x = 1\nscribe(x))';
    try {
        compileSource(source, { hoisting: false, debugTokens: false });
        assert.fail('ожидалась ошибка');
    } catch (e) {
        assert.ok(e instanceof CompileError);
        assert.equal(e.diagnostics.length, 1);
        assert.equal(formatDiagnostic(e.diagnostics[0], source, 'main.lat'), [
            "ошибка: Ожидалось выражение, а встретилось ')'",
            ' --> main.lat:2:10',
            '  |',
            '2 | scribe(x))',
            '  |          ^',
        ].join('\n'));
    }
});
