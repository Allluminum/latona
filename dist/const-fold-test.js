const a = 7;

console.log("a =", a);

const b = "helloworld";

console.log(b);

const c = (!(false || true));

console.log("c (should be falsum):", c);

let x = 10;

console.log("x + 5 =", (x + 5));

let arr = [1, 2, 3];

console.log("arr[0] would be", arr);

function calc(n) {
  return ((n * 2) + 1);
}

console.log("calc(3) =", calc(3));