// Невалидный исходник должен давать ошибку компиляции с позицией,
// а не «успешную» компиляцию в сломанный JS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSource } from '../compiler.js';

const cases: Array<[string, string, RegExp]> = [
    ['незакрытая строка', 'scribe("abc', /Не закрытая строка.*строка 1, столбец 8/],
    ['перевод строки внутри строки', 'scribe("ab\ncd")', /Не закрытая строка.*строка 1, столбец 8/],
    ['неизвестная escape-последовательность', 'scribe("a\\qb")', /escape-последовательность '\\q'.*строка 1, столбец 10/],
    ['неполная \\u', 'scribe("\\u12")', /escape-последовательность.*строка 1, столбец 9/],
    ['неизвестный символ', 'varia x = 1\nvaria y = @', /Неизвестный символ '@'.*строка 2, столбец 11/],
    ['присваивание литералу', '1 = 2', /Нельзя присвоить.*строка 1, столбец 3/],
    ['присваивание вызову', 'f() = 2', /Нельзя присвоить/],
];

for (const [name, source, message] of cases) {
    test(name, () => {
        assert.throws(() => compileSource(source, { hoisting: false, debugTokens: false }), message);
    });
}
