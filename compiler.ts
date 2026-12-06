// compiler.ts — программный API компилятора (без CLI, без файловой системы).
//
// Конвейер: Lexer → Parser → [хоистинг] → resolve (имена) → typecheck (типы) → CodeGenerator.
import { Parser } from './parser.js';
import { CodeGenerator } from './codegen.js';
import { CompileError } from './diagnostics.js';
import { applyHoisting } from './passes/hoisting.js';
import { resolve } from './passes/resolve.js';
import { typecheck } from './passes/typecheck.js';

export interface CompileOptions {
    /** var-style хоистинг (флаг --hoist). */
    hoisting: boolean;
    /** Печатать токены лексера в консоль (отладочный лог). По умолчанию включено. */
    debugTokens?: boolean;
}

/** Компилирует исходник Latona в JavaScript. Любая ошибка в программе — CompileError со всеми найденными диагностиками. */
export function compileSource(source: string, options: CompileOptions = { hoisting: false }): string {
    const parsed = new Parser(source, { debugTokens: options.debugTokens }).parse();
    const ast = options.hoisting ? applyHoisting(parsed, true) : parsed;

    // после хоистинга: проверяем порядок объявлений, который реально попадёт в JS
    const nameErrors = resolve(ast);
    if (nameErrors.length > 0) throw new CompileError(nameErrors);

    // типы — по исходному дереву: хоистинг не меняет смысл, а инициализаторы и аннотации там на своих местах
    const typeErrors = typecheck(parsed);
    if (typeErrors.length > 0) throw new CompileError(typeErrors);

    return new CodeGenerator().generate(ast);
}
