// compiler.ts — программный API компилятора (без CLI, без файловой системы).
import { Parser } from './parser.js';
import { CodeGenerator } from './codegen.js';
import { applyHoisting } from './passes/hoisting.js';

export interface CompileOptions {
    /** var-style хоистинг (флаг --hoist). */
    hoisting: boolean;
    /** Печатать токены лексера в консоль (отладочный лог). По умолчанию включено. */
    debugTokens?: boolean;
}

/** Компилирует исходник Latona в JavaScript. Ошибки лексера/парсера выбрасываются как Error. */
export function compileSource(source: string, options: CompileOptions = { hoisting: false }): string {
    const parser = new Parser(source, { debugTokens: options.debugTokens });
    let ast = parser.parse();
    if (options.hoisting) {
        ast = applyHoisting(ast, true);
    }
    return new CodeGenerator().generate(ast);
}
