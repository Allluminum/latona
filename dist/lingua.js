const discipuli = [{ nomen: "Marcus", notae: [5, 4, 5] }, { nomen: "Iulia", notae: [3, 4] }, { nomen: "Gaius", notae: [] }, { nomen: "Livia", notae: [2, 3, 2] }];

const summa = (lista) => lista.reduce((acc, x) => acc + x, 0);

function media(notae) {
  if (notae.length === 0) {
    throw { causa: "nullae notae" };
  }
  return summa(notae) / notae.length;
}

function gradus(m) {
  if (m >= 4.5) {
    return "optime";
  } else if (m >= 3.5) {
    return "bene";
  } else if (m >= 2.5) {
    return "satis";
  } else {
    return "male";
  }
}

let numerati = 0;

let optimi = [];

for (let d of discipuli) {
  try {
    const m = media(d.notae);
    console.log(`${d.nomen}: ${m.toFixed(2)} — ${gradus(m)}`);
    if (gradus(m) === "optime") {
      optimi.push(d.nomen);
    }
    numerati += 1;
  } catch (e) {
    console.log(`${d.nomen}: omissus (${e.causa})`);
  }
}

console.log(`numerati: ${numerati} ex ${discipuli.length}`);

console.log(`optimi: ${optimi.length > 0 ? optimi.join(", ") : "nemo"}`);

let i = 0;

let primus = null;

while (i < discipuli.length) {
  const d = discipuli[i];
  i += 1;
  if (d.notae.length === 0) {
    continue;
  }
  if (d.notae.every((n) => n > 2)) {
    primus = d.nomen;
    break;
  }
}

console.log(`primus sine duobus: ${primus}`);
