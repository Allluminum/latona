# Latona — учебный компилятор

**Latona** — это hand-written компилятор для небольшого императивного языка программирования с ключевыми словами на "латыни" (varia, constans, functio, si, dum, pro, reddo, scribe, crea и др.). Компилирует `.lat` → JavaScript.

Проект создан как **демонстрация для портфолио**: показывает понимание архитектуры компиляторов, AST, трансформационных проходов, feature flags / configurable pipeline.

## Архитектура

```
.lat → Lexer → Parser (recursive descent + precedence) → AST
       ↓ (опциональные passes/transforms, управляемые флагами)
       CodeGenerator → .js
```

Все сгенерированные файлы сохраняются в `dist/` (см. AGENTS.md).

## Feature flags

Единственный флаг: `--hoist` (var-style hoisting для `varia`, полное для `constans`/`functio`).

Включается через:
- CLI: `tsx compile.ts --hoist examples/demo.lat dist/demo.js`
- Конфиг: `latona.config.json` (или `--config`)
- Приоритет: CLI флаг > config

## Core language: объекты и массивы

### Объекты (Res)

`crea Res( "k" : v , ... )` — создание объектов через пары key : value. "Res" — лат. "вещь". Ключи и значения — любые выражения (включая nested объекты, функции). Доступ `.prop` / `["key"]`, вызов методов `.meth()` / `["meth"]()`.

### Массивы (Series)

`crea Series( elem1, elem2, ... )` — создание массивов. "Series" — лат. "ряд, последовательность". Доступ по индексу `arr[0]`, методы `.length`, `.push(val)`, `.pop()`.

Демонстрирует MemberExpr, обобщение Call (callee=expr), composable expr nodes.

## Быстрый старт

```bash
# Сборка компилятора (TS → dist/)
npm run build

# Компиляция примера (все outputs в dist/)
npx tsx compile.ts examples/init.lat dist/init.js
node dist/init.js

# С хоистингом
npx tsx compile.ts --hoist examples/hoist-test.lat dist/hoist-test.js
node dist/hoist-test.js

# Через конфиг (latona.config.json)
npx tsx compile.ts examples/hoist-test.lat dist/hoisted.js

# Объекты (core, всегда): crea + . / [] + вызовы методов
npx tsx compile.ts examples/objects-demo.lat dist/objects-demo.js
node dist/objects-demo.js

# Массивы (core, всегда): crea Series + .length / .push / .pop
npx tsx compile.ts examples/series-demo.lat dist/series-demo.js
node dist/series-demo.js
```

См. `examples/` и сгенерированные в `dist/`.

## Для портфолио / что изучает проект

- Рукописный lexer + recursive descent parser
- AST дизайн и visitor/transform passes
- Feature flags + config-driven compilation (реальная практика)
- Разделение frontend / passes / backend
- Latin-themed язык для уникальности + образовательные примеры (hoisting как var emulation, core objects с member/call как демонстрация expr nodes)

## Правила разработки (AGENTS.md)

- Всё на русском (планы, доки, комменты).
- После каждого изменения — git commit (через skill `git-session-commits`).
- Все сгенерированные .js — только в `dist/`.

## Лицензия / статус

Учебный проект. Идеально для демонстрации навыков компиляторостроения.
