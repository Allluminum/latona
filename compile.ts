// compile.ts
import { Parser } from './parser.js';
import { CodeGenerator } from './codegen.js';
import { applyHoisting } from './hoister.js';
import fs from 'fs/promises';
import path from 'path';

export interface CompileOptions {
    hoisting: boolean;
}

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
        if (arg === '--hoist' || arg === '--enable-hoisting') {
            result.hoisting = true;
            i++;
        } else if (arg === '--config') {
            result.configPath = args[i + 1];
            i += 2;
        } else if (arg.startsWith('--config=')) {
            result.configPath = arg.slice('--config='.length);
            i++;
        } else {
            // позиционные аргументы (input, output) — берём последние два не-флага
            if (!result.inputPath) {
                result.inputPath = arg;
            } else if (!result.outputPath) {
                result.outputPath = arg;
            }
            i++;
        }
    }

    // если позиционные пришли в другом порядке — подправим (последние два не-флага)
    const positionals = args.filter(a => !a.startsWith('--'));
    if (positionals.length >= 2) {
        result.inputPath = positionals[positionals.length - 2];
        result.outputPath = positionals[positionals.length - 1];
    }

    return result;
}

async function readJsonIfExists(filePath: string): Promise<any | null> {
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
        if (cfg) {
            if (typeof cfg.hoisting === 'boolean') {
                options.hoisting = cfg.hoisting;
            } else if (cfg.features && typeof cfg.features.hoisting === 'boolean') {
                options.hoisting = cfg.features.hoisting;
            }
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
        console.error('   или');
        console.error('   npm run compile -- [--hoist] [--config latona.config.json] input.lat output.js');
        console.error('');
        console.error('   Рекомендация: сохраняй все сгенерированные .js в dist/ (например dist/init.js, dist/hoist-test.js)');
        process.exit(1);
    }

    const inputPath = cli.inputPath;
    const outputPath = cli.outputPath;

    try {
        if (!inputPath.endsWith('.lat')) {
            console.warn('⚠️  Предупреждение: входной файл обычно должен иметь расширение .lat');
        }

        // Загружаем конфиг (если есть) + применяем флаг (флаг имеет приоритет)
        const config = await loadConfig(cli.configPath, inputPath);
        const hoistingEnabled = cli.hoisting || config.hoisting;

        console.log(`📄 Читаем ${inputPath}...`);
        const latonaCode = await fs.readFile(inputPath, 'utf-8');

        console.log('🔄 Парсинг...');
        const parser = new Parser(latonaCode);
        const ast = parser.parse();
        console.log(ast.body);

        let astToGenerate = ast;
        if (hoistingEnabled) {
            console.log('🔀 Применяем хоистинг (в стиле var)...');
            astToGenerate = applyHoisting(ast, true);
        }

        console.log('🔨 Генерация JavaScript...');
        const generator = new CodeGenerator();
        const jsCode = generator.generate(astToGenerate);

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

    } catch (error: any) {
        console.error('❌ Ошибка компиляции:');
        console.error(error.message);
        process.exit(1);
    }
}

main();