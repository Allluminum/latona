// compile.ts
import { compileSource, type CompileOptions } from './compiler.js';
import { CompileError, formatDiagnostic } from './diagnostics.js';
import fs from 'fs/promises';
import path from 'path';

async function fileExists(p: string): Promise<boolean> {
    try {
        await fs.access(p);
        return true;
    } catch {
        return false;
    }
}

interface CliResult {
    inputPath?: string;
    outputPath?: string;
    hoisting: boolean;
    configPath?: string;
}

/** Простой парсер CLI (без внешних зависимостей). */
function parseCliArgs(): CliResult {
    const args = process.argv.slice(2);
    const result: CliResult = { hoisting: false };

    let i = 0;
    while (i < args.length) {
        const arg = args[i];
        if (arg === '--hoist') {
            result.hoisting = true;
            i++;
        } else if (arg === '--config') {
            result.configPath = args[i + 1];
            i += 2;
        } else if (arg.startsWith('--config=')) {
            result.configPath = arg.slice('--config='.length);
            i++;
        } else {
            // позиционные аргументы (input, output)
            if (!result.inputPath) {
                result.inputPath = arg;
            } else if (!result.outputPath) {
                result.outputPath = arg;
            }
            i++;
        }
    }

    return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJsonIfExists(filePath: string): Promise<unknown> {
    try {
        const content = await fs.readFile(filePath, 'utf-8');
        return JSON.parse(content);
    } catch {
        return null;
    }
}

async function loadConfig(explicitConfigPath: string | undefined, inputPath: string | undefined): Promise<CompileOptions> {
    const options: CompileOptions = { hoisting: false };

    let configPath = explicitConfigPath;

    if (!configPath) {
        // 1. cwd
        const cwdConfig = path.resolve(process.cwd(), 'latona.config.json');
        if (await fileExists(cwdConfig)) {
            configPath = cwdConfig;
        } else if (inputPath) {
            // 2. рядом с входным файлом
            const siblingConfig = path.resolve(path.dirname(inputPath), 'latona.config.json');
            if (await fileExists(siblingConfig)) {
                configPath = siblingConfig;
            }
        }
    }

    if (configPath) {
        const cfg = await readJsonIfExists(configPath);
        if (isRecord(cfg)) {
            // поддерживаются { "hoisting": true } и { "features": { "hoisting": true } }
            const hoisting = cfg.hoisting ?? (isRecord(cfg.features) ? cfg.features.hoisting : undefined);
            if (typeof hoisting === 'boolean') options.hoisting = hoisting;
        } else {
            console.error(`❌ Не удалось прочитать конфиг: ${configPath}`);
            process.exit(1);
        }
    }

    return options;
}

async function main() {
    const cli = parseCliArgs();

    if (!cli.inputPath || !cli.outputPath) {
        console.error('❌ Использование:');
        console.error('   tsx compile.ts [--hoist] [--config <файл>] <input.lat> <output.js>');
        console.error('');
        console.error('   Рекомендация: сохраняй все сгенерированные .js в dist/ (например dist/init.js)');
        process.exit(1);
    }

    const inputPath = cli.inputPath;
    const outputPath = cli.outputPath;

    let latonaCode = '';
    try {
        if (!inputPath.endsWith('.lat')) {
            console.warn('⚠️  Предупреждение: входной файл обычно должен иметь расширение .lat');
        }

        // Загружаем конфиг (если есть) + применяем флаг (флаг имеет приоритет)
        const config = await loadConfig(cli.configPath, inputPath);
        const hoistingEnabled = cli.hoisting || config.hoisting;

        console.log(`📄 Читаем ${inputPath}...`);
        latonaCode = await fs.readFile(inputPath, 'utf-8');

        console.log('🔄 Парсинг и генерация JavaScript...');
        if (hoistingEnabled) {
            console.log('🔀 Применяем хоистинг (в стиле var)...');
        }
        const jsCode = compileSource(latonaCode, { hoisting: hoistingEnabled });

        await fs.mkdir(path.dirname(outputPath), { recursive: true });
        await fs.writeFile(outputPath, jsCode, 'utf-8');

        console.log(`✅ Успешно скомпилировано!`);
        console.log(`   Вход:  ${inputPath}`);
        console.log(`   Выход: ${outputPath}`);
        console.log(`   Размер: ${jsCode.length} байт`);
        if (hoistingEnabled) {
            console.log(`   Хоистинг: включён`);
        }

        if (!outputPath.startsWith('dist/') && !outputPath.startsWith('./dist/')) {
            console.warn('⚠️  Рекомендация: сохраняй вывод в dist/ (см. AGENTS.md)');
        }

    } catch (error) {
        if (error instanceof CompileError) {
            for (const d of error.diagnostics) console.error(formatDiagnostic(d, latonaCode, inputPath) + '\n');
            console.error(`❌ Компиляция не удалась: ошибок — ${error.diagnostics.length}`);
        } else {
            console.error('❌ Ошибка компиляции:');
            console.error(error instanceof Error ? error.message : String(error));
        }
        process.exit(1);
    }
}

main();