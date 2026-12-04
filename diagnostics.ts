// diagnostics.ts — ошибки компиляции с позицией в исходнике.

/** Позиция в исходнике (строки и столбцы с 1). */
export interface SourceLoc {
    line: number;
    col: number;
}

export interface Diagnostic {
    message: string;
    loc?: SourceLoc;
}

/** Короткая форма: «сообщение (строка L, столбец C)». */
export function formatShort(d: Diagnostic): string {
    return d.loc ? `${d.message} (строка ${d.loc.line}, столбец ${d.loc.col})` : d.message;
}

/**
 * Ошибка компиляции. Может содержать несколько диагностик
 * (например, семантический анализ сообщает обо всех найденных проблемах сразу).
 */
export class CompileError extends Error {
    constructor(public readonly diagnostics: Diagnostic[]) {
        super(diagnostics.map(formatShort).join('\n'));
        this.name = 'CompileError';
    }

    static at(message: string, loc?: SourceLoc): CompileError {
        return new CompileError([{ message, loc }]);
    }
}

/**
 * Полная форма с фрагментом исходника и указателем:
 *
 *   ошибка: Неизвестное имя 'y'
 *    --> main.lat:2:7
 *     |
 *   2 | scribe(y)
 *     |        ^
 */
export function formatDiagnostic(d: Diagnostic, source: string, fileName: string): string {
    if (!d.loc) return `ошибка: ${d.message}\n --> ${fileName}`;
    const { line, col } = d.loc;
    const text = (source.split('\n')[line - 1] ?? '').replace(/\r$/, '');
    const gutter = ' '.repeat(String(line).length);
    // табы в исходной строке сохраняем, чтобы указатель встал под нужный символ
    const pad = text.slice(0, col - 1).replace(/[^\t]/g, ' ');
    return [
        `ошибка: ${d.message}`,
        `${gutter}--> ${fileName}:${line}:${col}`,
        `${gutter} |`,
        `${line} | ${text}`,
        `${gutter} | ${pad}^`,
    ].join('\n');
}
