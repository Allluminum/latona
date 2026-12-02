(function() {
function bar() {
console.log("bar");
}

let foo;

foo = "foo";

bar();

console.log(foo);

try;

{
undeclared = 42;
console.log("leaked global (bad)");
}

catch(e);

{
console.log("no leak (good)");
}

console.log("done");
})();