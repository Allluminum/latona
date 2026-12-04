// Все примеры из examples/ компилируются и выполняются без ошибок.
// Директива `// @hoist` в первой строке включает хоистинг.
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileSource } from '../compiler.js';
import { runJs } from './run.js';

const examplesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');

for (const file of readdirSync(examplesDir).filter(f => f.endsWith('.lat')).sort()) {
    test(`examples/${file}`, () => {
        const source = readFileSync(path.join(examplesDir, file), 'utf-8');
        runJs(compileSource(source, { hoisting: source.startsWith('// @hoist'), debugTokens: false }));
    });
}
