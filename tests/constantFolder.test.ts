// Constant folding не должен менять наблюдаемое поведение программы.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Parser } from '../parser.js';
import { NodeType } from '../ast.js';
import { CodeGenerator } from '../codegen.js';
import { applyConstantFolding } from '../passes/constantFolder.js';
import { runJs } from './run.js';

const source = `
constans a = 1 + 2 * 3
constans b = "salve" + " " + "mundi"
constans c = !(falsum || verum)
constans d = 10 - -2
constans e = "n" + 1
constans f = nihil || "fallback"
constans g = 1 / 0
constans h = "\${1 + 1} \${nihil}"
constans i = 1 == "1"
scribe(a, b, c, d, e, f, g, h, i)
`;

test('свёртка сохраняет результат', () => {
    const ast = new Parser(source, { debugTokens: false }).parse();
    const plain = runJs(new CodeGenerator().generate(ast));
    const folded = applyConstantFolding(ast, true);
    assert.equal(runJs(new CodeGenerator().generate(folded)), plain);
    assert.equal(plain, '7 salve mundi false 12 n1 fallback Infinity 2 null false\n');
});

test('константные инициализаторы сворачиваются в литералы', () => {
    const folded = applyConstantFolding(new Parser(source, { debugTokens: false }).parse(), true);
    const inits = folded.body
        .filter(s => s.type === NodeType.DECLARATION)
        .map(s => s.type === NodeType.DECLARATION ? s.initializer?.type : undefined);
    // все, кроме 1 / 0 (деление на ноль не сворачиваем)
    assert.deepEqual(inits, [...Array(6).fill(NodeType.LITERAL), NodeType.BINARY_EXPR, NodeType.LITERAL, NodeType.LITERAL]);
});

test('свёртка включена в компиляцию: в JS попадают готовые значения', async () => {
    const { compileSource } = await import('../compiler.js');
    const js = compileSource('constans a = 1 + 2 * 3\nconstans s = "n = ${2 * 2}"\nconstans z = -0 * 1\nscribe(a, s, Object.is(z, -0))', { hoisting: false, debugTokens: false });
    assert.match(js, /const a = 7;/);
    assert.match(js, /const s = "n = 4";/);
    assert.match(js, /const z = -0;/);
    assert.equal(runJs(js), '7 n = 4 true\n');
});
