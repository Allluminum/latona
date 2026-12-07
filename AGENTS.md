# AGENTS.md для проекта Latona

## Язык общения и документации
- Исключение: `README.md` — витрина проекта на английском (портфолио); полная документация на русском — `README.ru.md`. При изменении языка обновлять оба.
**Обязательное правило:** Пиши **на русском языке**:

- Все планы реализации (включая plan.md в сессиях и любые design/implementation планы).
- Документацию (README, комментарии в коде, usage-сообщения, help-тексты).
- Сообщения об ошибках, логи, предупреждения (где они предназначены для пользователя).
- Ответы пользователю в чате, ревью, описания изменений.

Исключение: идентификаторы, ключевые слова и синтаксис кода (TypeScript/JavaScript) остаются на английском, как принято в экосистеме.

## Архитектура и стиль кода
- Компилятор построен по классической схеме: Lexer → Parser (recursive descent) → (опциональные трансформации) → CodeGenerator.
- Новые фичи (особенно те, что меняют семантику/порядок) реализуются как **отдельные AST-пассы/трансформеры** после парсинга, а не внутри парсера или генератора.
- По возможности сохраняй обратную совместимость: без флага/конфига поведение и вывод должны быть идентичны предыдущей версии.
- Для фич, включаемых флагами/конфигом (как hoisting), используй явный флаг/настройку в compile pipeline.
- Тестирование — в первую очередь end-to-end через compile + запуск сгенерированного .js: `npm test` (node:test). Новая фича — пара `tests/fixtures/<имя>.lat` + `.out` (ожидаемый stdout), ошибки — в `tests/errors.test.ts` / `tests/resolve.test.ts`. Добавляй примеры в `examples/` при необходимости (особенно для новых фич): все примеры автоматически компилируются и запускаются в `tests/examples.test.ts`.
- Типы AST — в `ast.ts`, у каждого узла `loc` (позиция для диагностики). Структуру узлов знает только `passes/visit.ts` (`children`/`mapChildren`): новый тип узла добавляется туда, проходы строятся поверх.
- Ошибки в программе пользователя — только `CompileError` (diagnostics.ts) с позицией, не голый `Error`. Голый `Error` — для внутренних ошибок компилятора.
- Конвейер: Parser → [hoisting] → resolve (имена) → typecheck (типы, по дереву ДО хоистинга) → CodeGenerator (см. compiler.ts).

## Хоистинг (уже реализованная фича)
- Полноценный в стиле `var`:
  - `varia` → split: `let name;` всплывает наверх блока, инициализирующее присваивание остаётся на месте оригинальной декларации в потоке.
  - `constans` → полная декларация с инициализатором перемещается наверх, **только если инициализатор статический** (литералы, операторы, crea, ссылки на functio и уже поднятые constans этого блока). Иначе остаётся на месте — перенос изменил бы результат.
  - `functio` → полная декларация функции перемещается наверх своего блока.
- Хоистинг применяется рекурсивно ко всем Block (включая Program.body как список statement'ов).
- Декларации в `pro (varia i = ...)` (for-init) **не** хоистятся.
- Изменения типов/эмиссии минимальны и локальны (DeclarationNode.initializer опционален, codegen умеет генерировать `let name;`).

## Feature flags
- Единственный флаг: `--hoist` (var-style hoisting).
- Свёртка констант (passes/constantFolder.ts) — не флаг: включена всегда, т.к. меняет только вид JS, но не поведение (это проверяют golden-тесты и tests/constantFolder.test.ts).
- Включается через CLI или `latona.config.json`.

## CLI и конфигурация
- Поддерживай как флаги CLI (`--hoist`, `--config ...`), так и файл `latona.config.json`.
- Конфиг ищется в cwd и/или рядом с входным .lat файлом.
- Флаг `--hoist` имеет высший приоритет (force on).

## Общие правила
- Не добавляй новых runtime-зависимостей без крайней необходимости.
- Сохраняй существующие debug-логи (console.log токенов и AST) — они полезны при разработке.
- При создании новых файлов следуй стилю проекта (ESM, импорты с расширением .js, строгий TS).
- **Все сгенерированные файлы Latona-компилятора (результирующие .js из .lat) должны сохраняться в директорию `dist/`.** Используй пути вида `dist/имя.js`, `dist/init-hoisted.js` и т.д. Не используй /tmp или другие места для постоянных/демо-выводов.

## Git и история изменений (обязательно!)
- Репозиторий инициализирован.
- **После каждого изменения** (search_replace, write, создание файлов, редактирование через терминал и т.д.) **обязательно делай git commit**.
- Для этого используй skill `git-session-commits` (доступен как `/git-session-commits`).
- Коммиты должны быть мелкими и осмысленными. Используй conventional commits.
- Все "сохранения" (в т.ч. выводы компилятора Latona) — в `dist/`, и они тоже должны быть закоммичены.
- Перед коммитом всегда проверяй `git status`.

Чтобы активировать автоматические коммиты в сессии, загрузи skill:
- `/git-session-commits` или просто попроси "включи автокоммиты после каждого изменения".

## Верификация и примеры
- Перед завершением задачи обязательно проведи верификацию по разделу плана (backward compat, split-поведение для varia с forward use, nested блоки, for-init, запуск сгенерированного кода): `npm test` и `npm run typecheck` (tsc --noEmit).
- При тестировании hoisting всегда сохраняй результат в `dist/` и запускай оттуда (`node dist/xxx.js`).

Если что-то неясно — уточни у пользователя. Всегда обновляй/ссылайся на актуальный план при сложных изменениях.

## Объекты (crea + Res)
- Core language feature (без флага).
- Создание: `crea Res(keyExpr, valueExpr, ...)` — "crea" (лат. создавать) вместо "new"; "Res" (лат. вещь) вместо "Objectum".
- Ключ/значение — любое выражение (литерал, ID (functio в т.ч.), nested crea, бинарные и т.д.).
- Доступ: `obj.prop` (dot) и `obj["key"]` (computed) — MemberExpression.
- Вызов "методов": `obj.meth(args)` и `obj["meth"](args)` — Call с callee=Member (или expr).
- В codegen: объектный литерал `{ key: v, [expr]: v }` (без runtime-хелпера). Неизвестный класс в `crea` — ошибка компиляции.
- Parser: обобщённый Call (callee: ASTNode), Member, CreateExpression; postfix chaining после primary.
- Пример: examples/objects-demo.lat (должен демонстрировать все виды доступа/вызовов + nested + functio-value).
- Всегда сохранять в dist/, коммит после правок, русский в доках/планах.
- Взаимодействует с hoisting (инициализаторы с crea переносятся корректно).

## Массивы (crea + Series)
- Core language feature (без флага).
- Создание: `crea Series(elem1, elem2, ...)` — "Series" (лат. ряд, последовательность).
- Элементы — любые выражения (литералы, ID, nested crea, бинарные и т.д.).
- Доступ по индексу: `arr[0]`, `arr[1]`, ... — MemberExpression с computed = true.
- Методы: `.length`, `.push(val)`, `.pop()` — работают через MemberExpr и CallExpr.
- В codegen: для Series генерирует `[elem1, elem2, ...]` (массив JS).
- Parser: special case в crea для className === "Series" (аргументы через запятую, без ключей); узел CreateExpression с `elements`.
- Пример: examples/series-demo.lat (должен демонстрировать создание, доступ, методы, вложенные массивы).
- Всегда сохранять в dist/, коммит после правок, русский в доках/планах.
- Взаимодействует с hoisting (инициализаторы с crea переносятся корректно).

## Управляющие конструкции и выражения (core, без флага)
- `alias si (...)` — else-if (IfStatement.elseBranch может быть IfStatement).
- `frange` / `perge` — break / continue; вне цикла — ошибка resolve (граница функции сбрасывает контекст цикла).
- `pro (x ex lista)` — for-of → `for (let x of lista)`; различается с обычным `pro (...; ...; ...)` по `ex` после имени.
- `conare { } cape (e) { } denique { }`, `iace expr` — try/catch/finally/throw.
- `+= -= *= /= %=` — AssignmentExpression.operator; тернарный `c ? a : b` — ConditionalExpression.
- Функции-выражения: `functio [имя](...) { }` и лямбды `x => expr`, `(a, b) => { }` — FunctionExpression (arrow: true/false).
- Подстановки `"...${expr}..."` — лексер выдаёт TEMPLATE с частями, каждое `${}` разбирается отдельным Parser со смещением позиции (ошибки указывают место в файле). `\${` — буквальный текст.
- `==` / `!=` компилируются в `===` / `!==` (сравнение в Latona строгое).
- Ключевые слова допустимы как имена свойств (`o.ex`, `crea Res(si : 1)`), кроме verum/falsum/nihil.
- Пример всего вместе: examples/lingua.lat (→ dist/lingua.js).

## Классы (genus) — core
- `genus A [ex B] { initium(...) { } methodus(...) { } }` → `class A extends B { constructor ... }`; `ipse` → this, `superior(...)`/`superior.m()` → super.
- `crea X(...)` для любого имени, кроме Res/Series → `new X(...)` (NewExpression); `x est X` → instanceof.
- `communis m() {}` → `static m() {}`; communis — контекстное слово (как initium), не ключевое: вне genus и как имя метода `communis()` — обычный идентификатор. В typecheck ipse в communis-методе имеет тип самого genus (k: 'class'), методы — ClassInfo.statics.
- resolve: ipse только в методах и лямбдах внутри них (functio сбрасывает контекст), superior только в наследнике, superior(...) только в initium, initium наследника обязан вызвать superior(...).

## Сопоставление с образцом (elige) — core
- Образцы (PatternNode): литерал, `_`, имя, `Res(k : p, k2)`, `Series(a, ...r)`, `Genus(k : p)`, альтернативы `p | q`; условие `si`.
- Выражение → стрелочная IIFE (без подходящей ветки — throw); инструкция → блок с меткой `elige$N` и if (reddo/frange работают как обычно).
- Полнота (typecheck.match): выражение — всегда, инструкция — если в типе субъекта есть genus/Nihil. excludeByPattern убирает варианты, пойманные веткой без si.
- `isIrrefutable` (ast.ts) общий для resolve (недостижимые ветки) и codegen (нужен ли throw).

## Типы — core, постепенные
- Аннотации (TypeNode, Param.type, returnType, DeclarationNode.typeAnnotation) необязательны и стираются в codegen.
- Модель — passes/types.ts (Type, assignable, union, overlaps), проверка — passes/typecheck.ts. Неизвестное = Quodvis (any), поэтому код без аннотаций не должен давать ложных ошибок — это проверяет тест «типичный код без аннотаций».
- Методы JS (Series/Textus/Numerus/Math) — таблица passes/builtins.ts; неописанный метод = Quodvis, поэтому добавлять в таблицу можно только сигнатуры, совместимые с JS (необязательные аргументы — через min).
- Новая конструкция языка → добавить её в typecheck.expr/statement (иначе она получит Quodvis через default).
- Пример: examples/figurae.lat.

## Песочница и CI
- playground/ — онлайн-песочница (компилятор в браузере, запуск в Web Worker с таймаутом). Сборка: `npm run playground` → site/ (не коммитится), локально `npm run playground:serve`.
- compiler.ts и всё, что он импортирует, не должны зависеть от Node (fs, path, process) — иначе сломается песочница.
- .github/workflows/ci.yml: typecheck + тесты + сборка песочницы на Node 20/22/24; при пуше в main — деплой site/ на GitHub Pages.
- Новый пример в examples/ — добавить его имя в EXAMPLES в playground/main.ts.
