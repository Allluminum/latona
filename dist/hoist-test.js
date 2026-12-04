function demo() {
  let x;
  function nested() {
    let innerVal;
    console.log("7. перед inner в nested:", innerVal);
    innerVal = "привет из nested";
    console.log("8. после innerVal:", innerVal);
    return innerVal;
  }
  console.log("1. перед объявлением x:", x);
  x = 42;
  console.log("2. после объявления x:", x);
  x = 100;
  console.log("3. после переприсваивания:", x);
  if (true) {
    const y = "const-значение";
    console.log("4. в if перед y:", y);
    console.log("5. в if после y:", y);
  }
  while (x > 90) {
    let z;
    z = "внутри dum";
    console.log("6. z внутри dum:", z);
    x = x - 5;
  }
  console.log("9. результат nested():", nested());
}

let topVar;

function topFunc() {
  return "topFunc hoisted";
}

demo();

console.log("10. top-level перед topVar:", topVar);

topVar = "top-уровень";

console.log("11. top-level после topVar:", topVar);

console.log("12. topFunc:", topFunc());
