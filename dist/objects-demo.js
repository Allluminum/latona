function Objectum(...args) {
  const obj = {};
  for (let i = 0; i < args.length; i += 2) {
    if (i + 1 < args.length) obj[args[i]] = args[i + 1];
  }
  return obj;
}

function saluto(nomen) {
  return (("Salve, " + nomen) + "!");
}

let o1 = Objectum("name", "Latona", "year", 2026, "greet", saluto, "meta", Objectum("nested", "verum", ("computedKey" + "Test"), 42));

console.log("=== Простые свойства через dot и [] ===");

console.log("name:", o1.name);

console.log("year via bracket:", o1["year"]);

console.log("=== Вызов методов (dot и bracket) ===");

console.log(o1.greet("mundi"));

console.log(o1["greet"]("orbis"));

console.log("=== Nested + computed key в значении ===");

console.log("meta.nested:", o1.meta.nested);

console.log("meta via bracket + inner dot:", o1["meta"].nested);

console.log("=== Объект как значение и внутри блоков ===");

{
  const blockObj = Objectum("from", "block", "val", (1 + 2));
console.log("blockObj.from:", blockObj.from);
console.log("blockObj val expr:", blockObj.val);
}

console.log("=== Готово (objects-demo) ===");