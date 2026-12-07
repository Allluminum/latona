# Latona

[English](README.md) · **Русский** · [Песочница](https://allluminum.github.io/latona/)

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
  → typecheck        passes/typecheck.ts постепенная проверка типов (модель — passes/types.ts)
  → свёртка констант passes/constantFolder.ts
  → CodeGenerator    codegen.ts          JS со скобками по приоритетам операторов; типы стираются
```

- `passes/visit.ts` — единственное место, которое знает структуру узлов (`children`, `mapChildren`,
  `transformUp`, `some`); проходы строятся поверх него.
- `passes/constantFolder.ts` — свёртка констант (`1 + 2 * 3 → 7`, `"${1 + 1}" → "2"`, `verum ? a : b → a`), включена всегда: меняет вид JS, но не поведение.
- `compiler.ts` — программный API: `compileSource(source, { hoisting })`.
- `compile.ts` — CLI.

## Язык

Обзор на двух программах: `examples/lingua.lat` (основы), `examples/figurae.lat` (genus, elige, типы).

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
| `genus Canis ex Animal { initium(n) { superior(n) } latra() { reddo ipse.n } }` | `class … extends …`, `constructor`, `super`, `this` |
| `communis ex(n) { reddo crea Canis(n) }` в genus | `static ex(n) { … }`; `ipse` в нём — сам genus |
| `crea Canis("Rex")`, `crea Map()` | `new Canis("Rex")`, `new Map()` |
| `x est Canis` | `x instanceof Canis` |
| `elige (x) { casus … => … }` | сопоставление с образцом (см. ниже) |

Операторы, от слабых к сильным:

| Операторы | Примечание |
|---|---|
| `=` `+=` `-=` `*=` `/=` `%=` | |
| `c ? a : b` | |
| `\|\|` | |
| `&&` | |
| `==` `!=` | **строгие**: компилируются в `===` / `!==` |
| `<` `>` `<=` `>=` `est` | |
| `+` `-` | |
| `*` `/` `%` | |
| `-x`, `!x` | унарные |

- Строки в `"..."` или `'...'`, escape-последовательности `\n \t \r \0 \\ \" \' \uXXXX \$`.
  - В подстановке `${...}` может стоять любое выражение, в том числе строки с той же кавычкой и вложенные подстановки.
  - `\${` — буквальный текст `${`.
  - Перенос строки внутри строки запрещён.
- `;` необязательна. Комментарии `//` и `/* */`.
- Встроенные объекты JS (`Math`, `JSON`, `Number`, …) доступны без объявления; методы массивов и строк — как в JS.

## Сопоставление с образцом: `elige`

```
elige (valor) {
  casus 0 | 1 => "parvum"                        // литералы, альтернативы
  casus -1 => "minus unum"
  casus Canis(nomen : n) => "canis ${n}"          // genus: instanceof + свойства
  casus Res(x, y : 0) => "in axe, x = ${x}"       // объект; x ≡ x : x
  casus Felis(_) => "felis"                      // _ — что угодно: Felis(_) ≡ Felis()
  casus Series() => "vacua"
  casus Series(primus, ...reliqua) => primus      // массив, остаток — Series
  casus n si n < 0 => "negativum"                 // связывание + условие
  casus _ => "aliud"
}
```

- **В позиции выражения** ветки — выражения. Если ни один образец не подошёл, бросается `Error`. Компилируется в стрелочную IIFE, поэтому `ipse` внутри работает.
- **Отдельной инструкцией** ветки могут быть блоками `{ … }`. Компилируется в блок с меткой и `if`, поэтому `reddo`, `frange` и `perge` внутри веток относятся к внешней функции и циклу.
- **Ветка с ложным условием `si`** передаёт ход следующей ветке.
- **Полнота.** `elige`-выражение обязано разобрать все варианты типа субъекта: для `C | Q | Nihil` нужны ветки `C()`, `Q()` и `nihil` (или `casus _`). Инструкция проверяется так же, если среди вариантов есть `genus` или `Nihil`. `verum` + `falsum` покрывают `Logicum`, `Res()` — любой объект, `Series(...r)` — любой массив; числа и строки литералами не исчерпать.
- **Компилятор сообщает:**
  - о ветке после `casus _` — она недостижима;
  - о связывании имён внутри `|`;
  - об образце, который не может совпасть по типу (`casus "a"` для `Numerus`).

## Типы

Типизация постепенная: аннотации необязательны, при генерации JS они стираются.

```
functio media(notae: Series<Numerus>): Numerus { … }
varia forsitan: Textus | Nihil = nihil
constans f: Functio(Numerus): Numerus = x => x * 2
functio distantia(a: Punctum, b: Punctum): Numerus { … }    // genus — тоже тип
```

**Типы:**
- `Numerus`, `Textus`, `Logicum`, `Nihil`;
- `Quodvis` (что угодно);
- `Res` (объект), `Series<T>`;
- `Functio` и `Functio(A, B): R`;
- имена `genus`;
- объединения `A | B`.

**Вывод типов:**
- **Переменная** получает тип инициализатора (`varia x = nihil` — исключение: тип не фиксируется).
- **Функция** получает тип результата по своим `reddo`, лениво — поэтому её можно вызвать до объявления.
- **`crea Res(a : 1)`** имеет тип с известными полями.
- **Поля `genus`** — это всё, что присваивается через `ipse.x = …`.
- **Лямбда** берёт типы параметров из ожидаемого типа (`applica(x => x * 2, 3)`).
- **Методы JS** описаны в `passes/builtins.ts`:
  - `Series`: `map`, `filter`, `reduce`, `find`, `push`, `sort`, `join`, `slice`, `includes` и др.;
  - `Textus`: `split`, `slice`, `toUpperCase`, `padStart` и др.;
  - `Numerus`: `toFixed`;
  - `Math`.
  Колбэк получает тип элемента (`l.map(x => x * 2)` — `Series<Numerus>`); `find` возвращает `T | Nihil`; компаратор `sort` обязан вернуть число.
- **Неизвестное** (прочие значения из JS, параметры без аннотаций) имеет тип `Quodvis` и совместимо со всем.

**Проверяется:**
- присваивания;
- аргументы (количество и типы);
- `reddo`, а также отсутствие `reddo` при объявленном типе результата;
- операторы (`"a" - 1`, `verum + 1`);
- заведомо ложные `==`;
- свойства объектов и `genus`;
- свойства значения-объединения: при `C | Nihil` нужно сначала проверить `!= nihil`; при `C | Q` свойство должно быть у обоих `genus`;
- индексы `Series`;
- `pro … ex` по не-коллекции;
- образцы `elige`.

**Сужение:**
- в ветке `si (x != nihil)` у `x` нет `Nihil`;
- в `si (x est Canis)` `x` имеет тип `Canis`;
- то же в `dum`, `c ? a : b` и в правой части `&&` / `||`;
- в `elige`: в ветке `casus Canis(...)` сам субъект имеет тип `Canis`; ветка без `si`, целиком ловящая часть типа (`casus nihil`, `casus Canis()`), убирает её у следующих веток;
- `l.filter(x => x != nihil)` даёт `Series` без `Nihil` (условие лямбды сужает элемент).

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
- `ipse` вне методов, `superior` вне наследника, `initium` наследника без `superior(…)`;
- недостижимые ветки `elige`;
- имена, зарезервированные в JS.

## Хоистинг (`--hoist`)

Var-style хоистинг в пределах блока:
- `functio` переносится в начало блока;
- `varia` превращается в `let x;` в начале блока, а присваивание остаётся на месте;
- `constans` переносится, только если её инициализатор статический: литералы, операторы, `crea`, ссылки на функции и уже поднятые константы. Иначе перенос изменил бы результат.

Хоистинг включается флагом `--hoist` или в `latona.config.json` (`{ "hoisting": true }`). Конфиг ищется в текущей папке и рядом с входным файлом. По умолчанию хоистинг выключен.

## Песочница

https://allluminum.github.io/latona/ — компилятор работает прямо в браузере: слева код на Latona, справа JS и вывод программы.
- Программа выполняется в Web Worker; бесконечный цикл останавливается через 2 с.
- Ошибки компиляции показываются с фрагментом исходника, строки с ошибками отмечены в нумерации.
- Код хранится в адресе страницы (`#code=…`, `#example=имя`) — ссылкой можно поделиться.

Локально: `npm run playground:serve` (сборка в `site/`, сервер на :8080). Публикуется на GitHub Pages из CI при пуше в `main`.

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
- `tests/resolve.test.ts` — ошибки имён и областей видимости.
- `tests/typecheck.test.ts` — ошибки типов, сужение, отсутствие ложных срабатываний на коде без аннотаций.
- `tests/constantFolder.test.ts` — свёртка не меняет поведение программы.
- `tests/examples.test.ts` — все `examples/*.lat` компилируются и выполняются.
