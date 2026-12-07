class Figura {
  constructor(nomen) {
    this.nomen = nomen;
  }

  describe() {
    return `${this.nomen} (area ${area(this).toFixed(2)})`;
  }
}

class Circulus extends Figura {
  constructor(r) {
    super("circulus");
    this.r = r;
  }
}

class Rectangulum extends Figura {
  constructor(a, b) {
    super(a === b ? "quadratum" : "rectangulum");
    this.a = a;
    this.b = b;
  }
}

class Triangulum extends Figura {
  constructor(latera) {
    super("triangulum");
    this.latera = latera;
  }
}

function area(f) {
  return (($elige1) => {
    if ($elige1 instanceof Circulus && "r" in $elige1) {
      const r = $elige1.r;
      return Math.PI * r * r;
    }
    if ($elige1 instanceof Rectangulum && "a" in $elige1 && "b" in $elige1) {
      const a = $elige1.a;
      const b = $elige1.b;
      return a * b;
    }
    if ($elige1 instanceof Triangulum && "latera" in $elige1 && Array.isArray($elige1.latera) && $elige1.latera.length === 3) {
      const x = $elige1.latera[0];
      const y = $elige1.latera[1];
      const z = $elige1.latera[2];
      return heron(x, y, z);
    }
    {
      return 0;
    }
  })(f);
}

function heron(a, b, c) {
  const p = (a + b + c) / 2;
  return Math.sqrt(p * (p - a) * (p - b) * (p - c));
}

const figurae = [new Circulus(1), new Rectangulum(2, 3), new Rectangulum(2, 2), new Triangulum([3, 4, 5])];

for (let f of figurae) {
  console.log(f.describe());
}

function radius(f) {
  if (f instanceof Circulus) {
    return f.r;
  }
  return null;
}

function latusMaius(f) {
  return (($elige2) => {
    if ($elige2 instanceof Rectangulum) {
      return Math.max(f.a, f.b);
    }
    {
      return null;
    }
  })(f);
}

class Mensura {
  static unitas() {
    return "cm";
  }

  static forma(x) {
    return `${x.toFixed(1)} ${this.unitas()}`;
  }
}

const radii = figurae.map(radius).filter((r) => r !== null);

console.log(`radii: ${radii.join(", ")}`);

console.log(`latera maiora: ${figurae.map(latusMaius).filter((l) => l !== null).map((l) => Mensura.forma(l)).join(", ")}`);

const summa = figurae.reduce((acc, f) => acc + area(f), 0);

console.log(`summa arearum: ${summa.toFixed(2)}`);

function magnitudo(x) {
  return (($elige3) => {
    if ($elige3 === 0) {
      return "nulla";
    }
    {
      const n = $elige3;
      if (n < 5) {
        return "parva";
      }
    }
    {
      const n = $elige3;
      if (n < 10) {
        return "media";
      }
    }
    {
      return "magna";
    }
  })(x);
}

for (let f of figurae) {
  console.log(`${f.nomen}: ${magnitudo(area(f))}`);
}
