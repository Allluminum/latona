// Исполняет сгенерированный JS в изолированном контексте vm и возвращает
// то, что он напечатал через console.log (формат как у настоящего console.log).
import vm from 'node:vm';
import { format } from 'node:util';

export function runJs(js: string): string {
    let out = '';
    const fakeConsole = { log: (...args: unknown[]) => { out += format(...args) + '\n'; } };
    vm.runInNewContext(js, { console: fakeConsole }, { timeout: 2000 });
    return out;
}
