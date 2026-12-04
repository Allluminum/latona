// compiler.ts — программный API компилятора (без CLI, без файловой системы).
//
// Конвейер: Lexer → Parser → [хоистинг] → resolve (семантические проверки) → CodeGenerator.
import { Parser } from './parser.js';
import { CodeGenerator } from './codegen.js';
import { CompileError } from './diagnostics.js';
import { applyHoisting } from './passes/hoisting.js';
import { resolve } from './passes/resolve.js';

export interface CompileOptions {
    /** var-style хоистинг (флаг --hoist). */
    hoisting: boolean;
    /** Печатать токены лексера в консоль (отладочный лог). По умолчанию включено. */
    debugTokens?: boolean;
}

/** Компилирует исходник Latona в JavaScript. Любая ошибка в программе — CompileError со всеми найденными диагностиками. */
export function compileSource(source: string, options: CompileOptions = { hoisting: false }): string {
    let ast = new Parser(source, { debugTokens: options.debugTokens }).parse();
    if (options.hoisting) ast = applyHoisting(ast, true);

    // после хоистинга: проверяем порядок объявлений, который реально попадёт в JS
    const diagnostics = resolve(ast);
    if (diagnostics.length > 0) throw new CompileError(diagnostics);

    return new CodeGenerator().generate(ast);
}
