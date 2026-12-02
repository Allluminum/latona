# Latona — учебный компилятор с поддержкой feature flags

**Latona** — это hand-written компилятор для небольшого императивного языка программирования с ключевыми словами на "латыни" (varia, constans, functio, si, dum, pro, reddo, scribe и др.). Компилирует `.lat` → JavaScript.

Проект создан как **демонстрация для портфолио**: показывает понимание архитектуры компиляторов, AST, трансформационных проходов, feature flags / configurable pipeline, multiple backends и т.д.

## Архитектура (классическая + расширяемая)

```
.lat → Lexer → Parser (recursive descent + precedence) → AST
       ↓ (опциональные passes/transforms, управляемые флагами)
       CodeGenerator (pluggable targets) → .js (или python, vm, interpret)
```

Все сгенерированные файлы сохраняются в `dist/` (см. AGENTS.md).

## Feature flags (опциональные фичи)

Фичи включаются через:
- CLI: `tsx compile.ts --hoist --opt-const-fold examples/demo.lat dist/demo.js`
- Конфиг: `latona.config.json` (или `--config`)
- Приоритет: CLI флаг > config
- Список: `--list-features`

| Флаг / Config key              | Описание                                      | Что демонстрирует (для портфолио)          | Пример команды |
|--------------------------------|-----------------------------------------------|--------------------------------------------|---------------|
| `--hoist` / `hoisting`        | Var-style hoisting для `varia` (split decl+assign), полное для `constans`/`functio` | AST transforms, hoisting semantics, block scoping emulation | `--hoist` |
| `--opt-const-fold` / `constantFolding` | Сворачивание констант (1+2*3 → 7) на AST | Оптимизации (как бонус) | `--opt-const-fold` |
| `--tdz` | Temporal Dead Zone даже при хоистинге | dataflow + semantic checks | `--tdz` |
| `--no-implicit-globals` | Голые присваивания не создают глобалы (IIFE) | Scope hygiene | `--no-implicit-globals` |
| `--strict-redecl` | Ошибка на повторную декларацию | Semantic analysis / scope | `--strict-redecl` |
| `--function-scope` | Всё хоистится до уровня функции | Function vs block scope | `--function-scope` |
| `--funcs-first` | При хоистинге функции идут перед переменными | Политики порядка в трансформах | `--funcs-first` |
| `--require-decl` / `--init-at-decl` | Требовать декларацию перед использованием / инициализатор в точке хоиста | Политики инициализации и видимости | (как хоистинг) |
| (планируется) `--types`       | Аннотации типов + type checker pass          | Semantic analysis, symbol tables, type rules, diagnostics | `--types` |
| (планируется) `--target python` | Генерация Python вместо JS                  | Frontend/backend separation, multi-target codegen | `--target python` |
| (планируется) `--mode interpret` | Прямое выполнение на AST (без генерации)   | Интерпретатор vs компилятор, shared frontend | `--mode interpret` |

**Core language (всегда включено, не флаг)**: `crea Objectum( "k" : v , ... )` — создание объектов через пары key : value (второй вариант синтаксиса). Ключи и значения — любые выражения (включая nested объекты, функции). Доступ `.prop` / `["key"]`, вызов методов `.meth()` / `["meth"]()`. 

Демонстрирует MemberExpr, обобщение Call (callee=expr), composable expr nodes. (Вернули по запросу пользователя после обсуждения альтернатив в других языках.)

**Текущий статус**: hoisting + constant folding + core objects (crea + member + calls) работают. Другие — в roadmap (см. план в `.grok/sessions/.../plan.md`).

## Быстрый старт

```bash
# Сборка компилятора (TS → dist/)
npm run build

# Компиляция примера (все outputs в dist/)
npx tsx compile.ts examples/init.lat dist/init.js
node dist/init.js

# С флагами
npx tsx compile.ts --hoist --opt-const-fold examples/const-fold-test.lat dist/demo.js
node dist/demo.js

# Список фич
npx tsx compile.ts --list-features

# Через конфиг (latona.config.json)
npx tsx compile.ts examples/hoist-test.lat dist/hoisted.js

# Объекты (core, всегда): crea + . / [] + вызовы методов
npx tsx compile.ts examples/objects-demo.lat dist/objects-demo.js
node dist/objects-demo.js
```

См. `examples/` и сгенерированные в `dist/`.

## Для портфолио / что изучает проект

- Рукописный lexer + recursive descent parser
- AST дизайн и visitor/transform passes
- Feature flags + config-driven compilation (реальная практика)
- Оптимизации и семантический анализ
- Разделение frontend / passes / backend
- Latin-themed язык для уникальности + образовательные примеры (hoisting как var emulation, folding, core objects с member/call как демонстрация expr nodes)

Полный план и детали фич — в сессионном плане (`.grok/.../plan.md`).

## Правила разработки (AGENTS.md)

- Всё на русском (планы, доки, комменты).
- После каждого изменения — git commit (через skill `git-session-commits`).
- Все сгенерированные .js — только в `dist/`.

## Лицензия / статус

Учебный проект. Идеально для демонстрации навыков компиляторостроения.

Запускайте примеры с разными флагами — увидите разницу в генерируемом коде!
