# Latona

[![CI](https://github.com/Allluminum/latona/actions/workflows/ci.yml/badge.svg)](https://github.com/Allluminum/latona/actions/workflows/ci.yml)
[![Playground](https://img.shields.io/badge/try_it-playground-d9a54a)](https://allluminum.github.io/latona/)

**English** · [Русский](README.ru.md)

A small programming language with Latin keywords, compiled to JavaScript.
Latona has classes, pattern matching, and gradual static types.
The compiler is hand-written in TypeScript: no parser generators and no runtime dependencies.

**[▶ Try it in the browser](https://allluminum.github.io/latona/)**: the compiler runs client-side.

```
genus Figura { initium(nomen: Textus) { ipse.nomen = nomen } }

genus Circulus ex Figura {
  initium(r: Numerus) {
    superior("circulus")
    ipse.r = r
  }
}

genus Quadratum ex Figura {
  initium(a: Numerus) {
    superior("quadratum")
    ipse.a = a
  }
}

functio area(f: Circulus | Quadratum): Numerus {
  reddo elige (f) {
    casus Circulus(r) => Math.PI * r * r
    casus Quadratum(a) => a * a
  }
}

constans figurae = crea Series(crea Circulus(1), crea Quadratum(2))
pro (f ex figurae) {
  scribe("${f.nomen}: ${area(f).toFixed(2)}")
}
```

```
circulus: 3.14
quadratum: 4.00
```

Delete the `Quadratum` arm, or pass a string to `Circulus`, and compilation stops.
The compiler's messages are in Russian, as is the rest of the project:

```
ошибка: elige разбирает не все случаи: нет ветки для Quadratum (добавь casus или casus _)
  --> main.lat:12:9
   |
12 |   reddo elige (f) {
   |         ^
```
*(not all cases are handled: no arm for `Quadratum`)*

```
ошибка: Аргумент 1 для crea Circulus: ожидается Numerus, а передан Textus
  --> main.lat:18:46
   |
18 | constans figurae = crea Series(crea Circulus("1"), crea Quadratum(2))
   |                                              ^
```
*(argument 1 of `crea Circulus`: expected `Numerus`, got `Textus`)*

## Highlights

- **Gradual type checking.** Annotations are optional and erased in the output.
  - Types are inferred from initializers and from `reddo` (return). A function's return type is inferred lazily, so it can be called before its declaration.
  - Lambdas take their parameter types from the context: in `l.map(x => …)`, `x` gets the element type.
  - Narrowing works with `x != nihil`, `x est Klass` (instanceof), `&&`/`||`, `?:`, `elige` arms, and `filter(x => x != nihil)`.
  - Unknown values (JS interop, unannotated parameters) get the type `Quodvis` (any). Untyped code therefore produces no false errors, and a regression test checks this.
- **Pattern matching (`elige`).** Patterns include literals, alternatives, bindings, guards, object/array/class patterns with `...rest`, and `_`.
  - Exhaustiveness checking over class unions, `Nihil`, and `Logicum`.
  - Unreachable-arm detection and patterns that can never match by type.
  - The expression form compiles to an IIFE. The statement form compiles to a labeled block, so `reddo`/`frange` inside arms keep their meaning.
- **Classes**: `genus`/`ex` (class/extends), `initium` (constructor), `ipse` (this), `superior` (super), `communis` (static).
- **Diagnostics**:
  - source snippets with carets;
  - all semantic errors reported at once;
  - scope analysis: unknown names, use before declaration (TDZ), assignment to constants, duplicates, `reddo` outside functions, `ipse` outside methods, JS reserved words;
  - positions point into `${…}` interpolations correctly.
- **Optional block-local hoisting** (`--hoist`). Only constants with statically safe initializers move, so hoisting never changes program output. Every test fixture is checked in both modes.

## Architecture

```
source .lat
  → Lexer          lexer.ts              tokens with positions, string escapes, ${…} templates
  → Parser         parser.ts             recursive descent → AST (ast.ts), every node has a source location
  → [hoisting]     passes/hoisting.ts    only with --hoist
  → resolve        passes/resolve.ts     scopes and names; collects all errors
  → typecheck      passes/typecheck.ts   gradual types (model: passes/types.ts, JS library: passes/builtins.ts)
  → const folding  passes/constantFolder.ts
  → CodeGenerator  codegen.ts            JS with minimal parentheses by operator precedence; types erased
```

- Each feature is a separate AST pass. The node structure is known only to `passes/visit.ts` (`children`, `mapChildren`, `transformUp`), and every pass is built on top of it.
- Syntax errors fail fast. Semantic and type errors are collected and sorted by position.
- `compiler.ts` is the programmatic API (`compileSource`) and has no Node dependencies. The CLI (`compile.ts`) and the browser playground share it.

## Language at a glance

| Latona | JavaScript |
|---|---|
| `varia` / `constans` | `let` / `const` |
| `functio f(a: Numerus): Textus { reddo … }`, `x => x * 2` | `function`, `return`, arrow functions |
| `si … alias si … alias` | `if … else if … else` |
| `dum`, `pro (…;…;…)`, `pro (x ex lista)` | `while`, `for`, `for…of` |
| `frange` / `perge` | `break` / `continue` |
| `conare / cape / denique / iace` | `try / catch / finally / throw` |
| `verum` / `falsum` / `nihil` | `true` / `false` / `null` |
| `==` / `!=` | `===` / `!==` (always strict) |
| `"Salve, ${nomen}!"` | template literal |
| `crea Res(a : 1)`, `crea Series(1, 2)` | `{ a: 1 }`, `[1, 2]` |
| `genus A ex B { initium() {…} communis f() {…} }` | `class A extends B { constructor() {…} static f() {…} }` |
| `crea A()`, `x est A`, `ipse`, `superior` | `new A()`, `instanceof`, `this`, `super` |
| `elige (x) { casus A(f) si f > 0 => … }` | pattern matching |
| `scribe(…)` | `console.log(…)` |

Types: `Numerus`, `Textus`, `Logicum`, `Nihil`, `Quodvis`, `Res`, `Series<T>`, `Functio(A): R`, class names, and unions `A | B`.

The full language reference is in [README.ru.md](README.ru.md) (Russian). Examples: [`examples/figurae.lat`](examples/figurae.lat) (classes, `elige`, types) and [`examples/lingua.lat`](examples/lingua.lat) (basics).

## Usage

```bash
npm ci
npx tsx compile.ts examples/figurae.lat dist/figurae.js && node dist/figurae.js
npx tsx compile.ts --hoist examples/hoist-test.lat dist/hoist-test.js

npm test                    # node:test: golden programs, diagnostics, resolver, type checker
npm run typecheck           # tsc --noEmit
npm run playground:serve    # playground at http://localhost:8080
```

### Tests

The tests use `node:test` and need no extra dependencies:

- **Golden tests.** `tests/fixtures/*.lat` are compiled and executed in `node:vm`, and stdout is compared with `*.out`. Each fixture runs both with and without hoisting.
- **Diagnostic tests** check the message and the exact `line:col` of every compile error.
- **Type-checker tests** cover inference, narrowing, exhaustiveness, and a "no false positives on untyped code" suite.
- **Constant folding** is tested for behavior preservation.

CI runs on Node 20, 22, and 24 and deploys the playground to GitHub Pages.
