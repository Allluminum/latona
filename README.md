# Latona

Компилятор небольшого императивного языка с латинскими ключевыми словами в JavaScript.
Написан вручную на TypeScript, без зависимостей в рантайме.

```
functio saluto(nomen) {
  si (nomen == nihil) { reddo "Salve, ignote!" }
  reddo "Salve, ${nomen}!"
}

constans homines = crea Series("Marcus", "Iulia", nihil)
pro (homo ex homines) {
  scribe(saluto(homo))
}
scribe("longitudines: ${homines.map(h => h ? h.length : 0).join(", ")}")
```

## Конвейер

```
исходник .lat
  → Lexer            lexer.ts            токены с позициями; строки с escape-последовательностями
  → Parser           parser.ts           рекурсивный спуск → AST (ast.ts), у каждого узла loc
  → [хоистинг]       passes/hoisting.ts  только с --hoist
  → resolve          passes/resolve.ts   области видимости и имена, собирает все ошибки сразу
  → CodeGenerator    codegen.ts          JS со скобками по приоритетам операторов
```

- `passes/visit.ts` — единственное место, которое знает структуру узлов (`children`, `mapChildren`,
  `transformUp`, `some`); проходы строятся поверх него.
- `passes/constantFolder.ts` — свёртка констант (`1 + 2 * 3 → 7`, `"${1 + 1}" → "2"`, `verum ? a : b → a`). Покрыта тестами, в CLI пока не подключена.
- `compiler.ts` — программный API: `compileSource(source, { hoisting })`.
- `compile.ts` — CLI.

## Язык

Полный обзор на одной программе — `examples/lingua.lat`.

| Latona | JavaScript |
|---|---|
| `varia x = 1` / `constans y = 2` | `let` / `const` (инициализатор обязателен) |
| `functio f(a, b) { reddo a + b }` | `function` / `return` |
| `functio (a) { ... }`, `x => x * 2`, `(a, b) => { ... }` | функция-выражение, стрелочная функция |
| `si (c) { } alias si (d) { } alias { }` | `if` / `else if` / `else` |
| `dum (c) { }` | `while` |
| `pro (varia i = 0; i < n; i += 1) { }` | `for` |
| `pro (x ex lista) { }` | `for (let x of lista)` |
| `frange` / `perge` | `break` / `continue` |
| `conare { } cape (e) { } denique { }` | `try` / `catch` / `finally` (`cape` без параметра тоже можно) |
| `iace valor` | `throw` |
| `verum` / `falsum` / `nihil` | `true` / `false` / `null` |
| `"Salve, ${nomen}!"` | `` `Salve, ${nomen}!` `` |
| `scribe(a, b)` | `console.log(a, b)` |
| `crea Res(name : "x", "k" + 1 : v)` | `{ name: "x", ["k" + 1]: v }` |
| `crea Series(1, 2, 3)` | `[1, 2, 3]` |
| `o.prop`, `o["key"]`, `o.meth()`, `a[0]` | то же (ключевые слова тоже годятся как имена свойств: `o.ex`) |

Операторы, от слабых к сильным:

| Операторы | Примечание |
|---|---|
| `=` `+=` `-=` `*=` `/=` `%=` | |
| `c ? a : b` | |
| `\|\|` | |
| `&&` | |
| `==` `!=` | **строгие**: компилируются в `===` / `!==` |
| `<` `>` `<=` `>=` | |
| `+` `-` | |
| `*` `/` `%` | |
| `-x`, `!x` | унарные |

- Строки в `"..."` или `'...'`, escape-последовательности `\n \t \r \0 \\ \" \' \uXXXX \$`.
  - В подстановке `${...}` может стоять любое выражение, в том числе строки с той же кавычкой и вложенные подстановки.
  - `\${` — буквальный текст `${`.
  - Перенос строки внутри строки запрещён.
- `;` необязательна. Комментарии `//` и `/* */`.
- Встроенные объекты JS (`Math`, `JSON`, `Number`, …) доступны без объявления; методы массивов и строк — как в JS.

## Ошибки

Компилятор останавливается на синтаксической ошибке и сообщает обо всех семантических сразу:

```
ошибка: Нельзя присвоить значение 'limes': это константа
 --> examples/demo.lat:3:1
  |
3 | limes = 10
  | ^
```

`resolve` проверяет:
- неизвестные имена;
- использование до объявления (TDZ);
- присваивание константе, функции или необъявленному имени;
- повторные объявления;
- `reddo` вне функции, `frange`/`perge` вне цикла;
- имена, зарезервированные в JS.

## Хоистинг (`--hoist`)

Var-style хоистинг в пределах блока:
- `functio` переносится в начало блока;
- `varia` превращается в `let x;` в начале блока, а присваивание остаётся на месте;
- `constans` переносится, только если её инициализатор статический: литералы, операторы, `crea`, ссылки на функции и уже поднятые константы. Иначе перенос изменил бы результат.

Хоистинг включается флагом `--hoist` или в `latona.config.json` (`{ "hoisting": true }`). Конфиг ищется в текущей папке и рядом с входным файлом. По умолчанию хоистинг выключен.

## Запуск

```bash
npm install
npx tsx compile.ts examples/init.lat dist/init.js && node dist/init.js
npx tsx compile.ts --hoist examples/hoist-test.lat dist/hoist-test.js
```

Скомпилированные примеры лежат в `dist/`. Сборка самого компилятора: `npm run build` (в `build/`).

## Тесты

```bash
npm test           # node:test
npm run typecheck  # tsc --noEmit
```

- `tests/fixtures/*.lat` + `*.out` — golden-тесты: файл компилируется, исполняется в `node:vm`, и stdout сравнивается с `.out`. Директива `// @hoist` в первой строке включает хоистинг. Новый тест — это просто новая пара файлов.
- `tests/errors.test.ts` — синтаксические ошибки и их позиции, формат диагностики.
- `tests/resolve.test.ts` — семантические ошибки.
- `tests/constantFolder.test.ts` — свёртка не меняет поведение программы.
- `tests/examples.test.ts` — все `examples/*.lat` компилируются и выполняются.
