let x = 42;

const y = "test";

const fraction = .1;

x = (((x + fraction) + fraction) + x);

function saluto(nomen) {
  if ((x > 41)) {
    return (("Salve, " + nomen) + "!");
  } else {
    return "nihil";
  }
}

const result = saluto("Dmitry");

console.log(result);

while ((x > 0)) {
x = (x - 1);
console.log("first loop", x);
}

const PI = 3.14159;

for (let i = 0; (i < 10); i = (i + 1)) {
console.log("second loop", i);
}