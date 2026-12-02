function Res(...args) {
  const obj = {};
  for (let i = 0; i < args.length; i += 2) {
    if (i + 1 < args.length) obj[args[i]] = args[i + 1];
  }
  return obj;
}

let numeri;

let last;

let verba;

let matrix;

numeri = [10, 20, 30, 40, 50];

console.log("=== Массив numeri ===");

console.log("numeri:", numeri);

console.log("length:", numeri.length);

console.log("=== Доступ по индексу ===");

console.log("numeri[0]:", numeri[0]);

console.log("numeri[2]:", numeri[2]);

console.log("numeri[4]:", numeri[4]);

console.log("=== Изменение элемента ===");

numeri[1] = 25;

console.log("numeri[1] после изменения:", numeri[1]);

console.log("=== Push и Pop ===");

numeri.push(60);

console.log("после push(60):", numeri);

console.log("новая length:", numeri.length);

last = numeri.pop();

console.log("pop() вернул:", last);

console.log("после pop():", numeri);

console.log("=== Строковый массив ===");

verba = ["salve", "mundi", "orbis"];

console.log("verba:", verba);

console.log("verba[1]:", verba[1]);

console.log("=== Вложенные массивы ===");

matrix = [[1, 2], [3, 4]];

console.log("matrix:", matrix);

console.log("matrix[0]:", matrix[0]);

console.log("matrix[1][0]:", matrix[1][0]);

console.log("=== Готово (series-demo) ===");