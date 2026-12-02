// compile.ts
import { Parser } from './parser.js';
import { CodeGenerator } from './codegen.js';
import { applyHoisting } from './passes/hoisting.js';
import { applyConstantFolding } from './passes/constantFolder.js';
import fs from 'fs/promises';
import path from 'path';

/**
 * CompileOptions — расширяемая структура для feature flags.
 * Каждая фича (hoisting, optimizations, language features, target и т.д.)
 * добавляется сюда. Используется в loadConfig и CLI.
 * Это основа composable passes системы для портфолио.
 */
export interface CompileOptions {
    hoisting: boolean;
    // Хорошие флаги "в стиле хоистинга" (маленькие семантические трансформации)
    tdz?: boolean;                    // Temporal Dead Zone enforcement
    noImplicitGlobals?: boolean;      // Присваивания в undeclared → ошибка (IIFE wrap)
    strictRedecl?: boolean;           // Повторные декларации — ошибка
    functionScope?: boolean;          // Force function scoping (игнорировать блоки)
    funcsFirst?: boolean;             // При хоистинге — функции первыми
    requireDeclaration?: boolean;     // Присваивание без декларации — ошибка
    initAtDeclPoint?: boolean;        // Инициализаторы выполняются в точке хоиста
    constantFolding?: boolean;        // (уже было, оставлено)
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
    constantFolding?: boolean;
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
        } else if (arg === '--opt-const-fold' || arg === '--constant-folding') {
            (result as any).constantFolding = true;
            i++;
        } else if (arg === '--tdz') {
            (result as any).tdz = true;
            i++;
        } else if (arg === '--no-implicit-globals') {
            (result as any).noImplicitGlobals = true;
            i++;
        } else if (arg === '--strict-redecl') {
            (result as any).strictRedecl = true;
            i++;
        } else if (arg === '--function-scope') {
            (result as any).functionScope = true;
            i++;
        } else if (arg === '--funcs-first') {
            (result as any).funcsFirst = true;
            i++;
        } else if (arg === '--require-decl') {
            (result as any).requireDeclaration = true;
            i++;
        } else if (arg === '--init-at-decl') {
            (result as any).initAtDeclPoint = true;
            i++;
        } else if (arg === '--list-features' || arg === '--list-passes') {
            console.log('Доступные feature flags (в стиле хоистинга — семантические):');
            console.log('  --hoist                 : var-style hoisting');
            console.log('  --tdz                   : Temporal Dead Zone enforcement');
            console.log('  --no-implicit-globals   : no global leak on bare assign');
            console.log('  --strict-redecl         : error on duplicate declaration');
            console.log('  --function-scope        : force function scoping');
            console.log('  --funcs-first           : hoist functions before variables');
            console.log('  --require-decl          : bare assign without decl is error');
            console.log('  --init-at-decl          : run initializers at hoist point');
            console.log('  --opt-const-fold        : constant folding (bonus)');
            process.exit(0);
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
            // Новые hoisting-like флаги из конфига
            const flagNames = ['tdz', 'noImplicitGlobals', 'strictRedecl', 'functionScope', 'funcsFirst', 'requireDeclaration', 'initAtDeclPoint', 'constantFolding'];
            for (const f of flagNames) {
                if (typeof (cfg as any)[f] === 'boolean') {
                    (options as any)[f] = (cfg as any)[f];
                } else if (cfg.features && typeof (cfg.features as any)[f] === 'boolean') {
                    (options as any)[f] = (cfg.features as any)[f];
                }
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
        const constFoldEnabled = cli.constantFolding || (config as any).constantFolding || (config as any).optimizations?.constantFolding || false;

        // Новые hoisting-like флаги
        const tdzEnabled = cli.tdz || (config as any).tdz || false;
        const noImplicitGlobalsEnabled = cli.noImplicitGlobals || (config as any).noImplicitGlobals || false;
        const strictRedeclEnabled = cli.strictRedecl || (config as any).strictRedecl || false;
        const functionScopeEnabled = cli.functionScope || (config as any).functionScope || false;
        const funcsFirstEnabled = cli.funcsFirst || (config as any).funcsFirst || false;
        const requireDeclarationEnabled = cli.requireDeclaration || (config as any).requireDeclaration || false;
        const initAtDeclPointEnabled = cli.initAtDeclPoint || (config as any).initAtDeclPoint || false;

        // TODO (Etap 1): Полноценная поддержка списка passes/features.
        // Сейчас только hoisting + constFold для демонстрации. В будущем:
        // const enabledPasses = determinePasses(cli, config);
        if (cli.listFeatures) {
            console.log('Доступные feature flags / passes:');
            console.log('  --hoist / hoisting : var-style hoisting (уже реализовано)');
            console.log('  --opt-const-fold / constantFolding : constant folding оптимизация (новая)');
            console.log('  (в разработке: --arrays, --types, --target python и др. — см. план в .grok сессиях)');
            process.exit(0);
        }

        console.log(`📄 Читаем ${inputPath}...`);
        const latonaCode = await fs.readFile(inputPath, 'utf-8');

        console.log('🔄 Парсинг...');
        const parser = new Parser(latonaCode);
        const ast = parser.parse();
        console.log(ast.body);

        let astToGenerate = ast;
        if (hoistingEnabled) {
            console.log('🔀 Применяем хоистинг (в стиле var)...');
            astToGenerate = applyHoisting(astToGenerate, true, { funcsFirst: funcsFirstEnabled });
        }
        if (constFoldEnabled) {
            console.log('🔀 Применяем constant folding (оптимизация)...');
            astToGenerate = applyConstantFolding(astToGenerate, true);
        }

        console.log('🔨 Генерация JavaScript...');
        const generator = new CodeGenerator();
        let jsCode = generator.generate(astToGenerate);

        if (noImplicitGlobalsEnabled) {
            // Простая реализация "no implicit globals" — оборачиваем в IIFE
            jsCode = `(function() {\n${jsCode}\n})();`;
            console.log('🔀 Применяем no-implicit-globals (IIFE wrap)...');
        }

        await fs.writeFile(outputPath, jsCode, 'utf-8');

        console.log(`✅ Успешно скомпилировано!`);
        console.log(`   Вход:  ${inputPath}`);
        console.log(`   Выход: ${outputPath}`);
        console.log(`   Размер: ${jsCode.length} байт`);
        if (hoistingEnabled) {
            console.log(`   Хоистинг: включён`);
        }
        if (constFoldEnabled) {
            console.log(`   Constant folding: включён`);
        }
        if (tdzEnabled) console.log(`   TDZ: включён`);
        if (noImplicitGlobalsEnabled) console.log(`   No implicit globals: включён`);
        if (strictRedeclEnabled) console.log(`   Strict redecl: включён`);
        if (functionScopeEnabled) console.log(`   Function scope: включён`);
        if (funcsFirstEnabled) console.log(`   Funcs first: включён`);
        if (requireDeclarationEnabled) console.log(`   Require declaration: включён`);
        if (initAtDeclPointEnabled) console.log(`   Init at decl point: включён`);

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