// Golden-тесты: каждый tests/fixtures/*.lat компилируется, исполняется,
// и его stdout сравнивается с одноимённым .out.
// Директива `// @hoist` в первой строке включает хоистинг.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileSource } from '../compiler.js';
import { runJs } from './run.js';

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

for (const file of readdirSync(fixturesDir).filter(f => f.endsWith('.lat')).sort()) {
    test(file, () => {
        const source = readFileSync(path.join(fixturesDir, file), 'utf-8');
        const expected = readFileSync(path.join(fixturesDir, file.replace(/\.lat$/, '.out')), 'utf-8');
        const hoisting = source.startsWith('// @hoist');
        const js = compileSource(source, { hoisting, debugTokens: false });
        assert.equal(runJs(js), expected);
    });

    // хоистинг только разрешает больше (чтение до объявления), но не меняет смысл корректной программы
    if (!file.startsWith('hoisting')) {
        test(`${file} с --hoist даёт тот же вывод`, () => {
            const source = readFileSync(path.join(fixturesDir, file), 'utf-8');
            const expected = readFileSync(path.join(fixturesDir, file.replace(/\.lat$/, '.out')), 'utf-8');
            assert.equal(runJs(compileSource(source, { hoisting: true, debugTokens: false })), expected);
        });
    }
}
