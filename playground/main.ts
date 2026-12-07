// playground/main.ts — онлайн-песочница: компиляция .lat в браузере, показ JS и запуск результата.
//
// Компилятор тот же, что в CLI (compiler.ts не зависит от Node). Сгенерированный JS выполняется
// в Web Worker: бесконечный цикл не вешает страницу — воркер останавливается по таймауту.
import { compileSource } from '../compiler.js';
import { CompileError, formatDiagnostic } from '../diagnostics.js';

const EXAMPLES = ['figurae', 'lingua', 'objects-demo', 'series-demo', 'init', 'hoist-test'] as const;
const RUN_TIMEOUT_MS = 2000;
const DEBOUNCE_MS = 350;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const editor = $<HTMLTextAreaElement>('editor');
const gutter = $<HTMLDivElement>('gutter');
const jsOut = $<HTMLPreElement>('js');
const output = $<HTMLPreElement>('output');
const status = $<HTMLSpanElement>('status');
const exampleSelect = $<HTMLSelectElement>('example');
const hoistBox = $<HTMLInputElement>('hoist');

// ---------- редактор: номера строк, Tab, общий скролл ----------

function renderGutter(errorLines: ReadonlySet<number> = new Set()): void {
    const count = editor.value.split('\n').length;
    let html = '';
    for (let i = 1; i <= count; i++) html += errorLines.has(i) ? `<span class="err">${i}</span>\n` : `${i}\n`;
    gutter.innerHTML = html;
    gutter.scrollTop = editor.scrollTop;
}

editor.addEventListener('scroll', () => { gutter.scrollTop = editor.scrollTop; });
editor.addEventListener('keydown', e => {
    if (e.key === 'Tab') {
        e.preventDefault();
        const { selectionStart: s, selectionEnd: end } = editor;
        editor.setRangeText('  ', s, end, 'end');
        schedule();
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        update();
    }
});

// ---------- компиляция и запуск ----------

let worker: Worker | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Правка кода: дальше в адресе — сам код, а не имя примера. */
function schedule(): void {
    renderGutter();
    exampleSelect.value = '';
    clearTimeout(timer);
    timer = setTimeout(() => { saveToUrl(); update(); }, DEBOUNCE_MS);
}

function update(): void {
    const source = editor.value;
    let js: string;
    try {
        js = compileSource(source, { hoisting: hoistBox.checked, debugTokens: false });
    } catch (e) {
        if (!(e instanceof CompileError)) throw e;
        stop();
        jsOut.textContent = '';
        output.className = 'error';
        output.textContent = e.diagnostics.map(d => formatDiagnostic(d, source, 'main.lat')).join('\n\n');
        renderGutter(new Set(e.diagnostics.flatMap(d => (d.loc ? [d.loc.line] : []))));
        setStatus(`${e.diagnostics.length} error${e.diagnostics.length === 1 ? '' : 's'}`, 'bad');
        return;
    }
    renderGutter();
    jsOut.textContent = js;
    run(js);
}

function stop(): void {
    worker?.terminate();
    worker = null;
}

function run(js: string): void {
    stop();
    output.className = '';
    output.textContent = '';
    setStatus('running…', '');
    const started = performance.now();
    const url = URL.createObjectURL(new Blob([WORKER_PRELUDE, js, '\n;postMessage({ kind: "done" });'], { type: 'text/javascript' }));
    const w = new Worker(url);
    worker = w;
    const kill = setTimeout(() => {
        if (worker !== w) return;
        stop();
        append(`\nОстановлено: программа работает дольше ${RUN_TIMEOUT_MS / 1000} с (бесконечный цикл?)`, 'err');
        setStatus('timeout', 'bad');
    }, RUN_TIMEOUT_MS);
    w.onmessage = (e: MessageEvent<{ kind: 'log' | 'error' | 'done'; text?: string }>) => {
        if (worker !== w) return;
        const { kind, text } = e.data;
        if (kind === 'log') append(text ?? '');
        if (kind === 'error' || kind === 'done') {
            clearTimeout(kill);
            URL.revokeObjectURL(url);
            stop();
            if (kind === 'error') {
                append(text ?? '', 'err');
                setStatus('runtime error', 'bad');
            } else {
                setStatus(`ok · ${Math.round(performance.now() - started)} ms`, 'good');
            }
        }
    };
}

function append(text: string, cls?: string): void {
    const line = document.createElement('span');
    if (cls) line.className = cls;
    line.textContent = text + '\n';
    output.appendChild(line);
}

function setStatus(text: string, cls: string): void {
    status.textContent = text;
    status.className = cls;
}

/** Выполняется в воркере перед программой: console.log → сообщения странице, печать как в Node. */
const WORKER_PRELUDE = `
const __show = (v, depth = 0) => {
  if (typeof v === 'string') return depth === 0 ? v : JSON.stringify(v);
  if (typeof v === 'function') return v.toString().startsWith('class') ? '[class ' + v.name + ']' : '[Function: ' + (v.name || 'anonymous') + ']';
  if (v === null || typeof v !== 'object') return String(v);
  if (depth > 3) return Array.isArray(v) ? '[Array]' : '[Object]';
  if (Array.isArray(v)) return v.length === 0 ? '[]' : '[ ' + v.map(x => __show(x, depth + 1)).join(', ') + ' ]';
  if (v instanceof Error) return v.stack || String(v);
  if (v instanceof Map) return 'Map(' + v.size + ') { ' + [...v].map(([k, x]) => __show(k, depth + 1) + ' => ' + __show(x, depth + 1)).join(', ') + ' }';
  const name = v.constructor && v.constructor !== Object ? v.constructor.name + ' ' : '';
  const keys = Object.keys(v);
  if (keys.length === 0) return name + '{}';
  return name + '{ ' + keys.map(k => (/^[A-Za-z_$][\\w$]*$/.test(k) ? k : JSON.stringify(k)) + ': ' + __show(v[k], depth + 1)).join(', ') + ' }';
};
const __log = (...args) => postMessage({ kind: 'log', text: args.map(a => __show(a)).join(' ') });
self.console = { log: __log, info: __log, warn: __log, error: __log };
self.addEventListener('error', e => { e.preventDefault(); postMessage({ kind: 'error', text: 'Uncaught ' + (e.error && e.error.stack ? e.error.stack.split('\\n')[0] : e.message) }); });
`;

// ---------- примеры и ссылки ----------

async function loadExample(name: string, hoist?: boolean): Promise<void> {
    const response = await fetch(`examples/${name}.lat`);
    const source = await response.text();
    exampleSelect.value = name;
    hoistBox.checked = hoist ?? source.startsWith('// @hoist');
    saveToUrl();
    editor.value = source;
    editor.scrollTop = 0;
    renderGutter();
    update();
}

/** Состояние в адресе — ссылкой можно поделиться: #example=имя или #code=base64 (после правки), &hoist=1. */
function saveToUrl(): void {
    const params = new URLSearchParams();
    if (exampleSelect.value) {
        params.set('example', exampleSelect.value);
    } else {
        let binary = '';
        for (const b of new TextEncoder().encode(editor.value)) binary += String.fromCharCode(b);
        params.set('code', btoa(binary));
    }
    if (hoistBox.checked) params.set('hoist', '1');
    history.replaceState(null, '', `#${params}`);
}

/** true — код взят из адреса. */
function loadFromUrl(): boolean {
    const params = new URLSearchParams(location.hash.slice(1));
    // без &hoist пример берёт флаг из своей первой строки (// @hoist)
    const hoist = params.has('hoist') ? params.get('hoist') === '1' : undefined;
    const example = params.get('example');
    if (example && (EXAMPLES as readonly string[]).includes(example)) {
        void loadExample(example, hoist);
        return true;
    }
    const code = params.get('code');
    if (!code) return false;
    try {
        editor.value = new TextDecoder().decode(Uint8Array.from(atob(code), c => c.charCodeAt(0)));
    } catch {
        return false;
    }
    hoistBox.checked = hoist ?? false;
    exampleSelect.value = '';
    renderGutter();
    update();
    return true;
}

for (const name of EXAMPLES) exampleSelect.add(new Option(`${name}.lat`, name));
exampleSelect.addEventListener('change', () => void loadExample(exampleSelect.value));
editor.addEventListener('input', schedule);
hoistBox.addEventListener('change', () => { saveToUrl(); update(); });
$<HTMLButtonElement>('run').addEventListener('click', update);

// вставленная ссылка или «назад» меняют только #… — страница не перезагружается
window.addEventListener('hashchange', () => { loadFromUrl(); });

if (!loadFromUrl()) void loadExample(EXAMPLES[0]);
