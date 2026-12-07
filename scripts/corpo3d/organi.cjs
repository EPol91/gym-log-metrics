// Z-Anatomy (estratto da esporta_za.py) → due file per il mockup:
//  mockup-3d-organi.bin  : cuore, tronco polmonare, fegato, tiroide + vasi (linee), già dentro il corpo MakeHuman
//  mockup-3d-muscoli.bin : corpo scuoiato (muscoli per zona + ossa di testa, mani, piedi), alto 1,80 m
// Formato: 'ETPZ', u32 lunghezza intestazione JSON, JSON, (pad a 4), poi per ogni parte pos i16 (x,y,z) e ind u16.
// Contenuto CC BY-SA 4.0 (Z-Anatomy, da BodyParts3D CC BY-SA 2.1 JP).
const fs = require('fs');
const [IN, DIR] = process.argv.slice(2);
const j = JSON.parse(fs.readFileSync(IN, 'utf8'));

// --- trasformazioni Blender (z su, davanti -y) → three (y su, davanti +z)
// organi: incisura giugulare Z-Anatomy 1,404 → 1,455 nel corpo MakeHuman (2 cm sotto l'attacco delle clavicole: arco aortico dietro il manubrio); scala 0,963 (incisura → sinfisi pubica)
const SO = 0.963, DZ = 0.02;
const TO = (x, y, z) => [x * SO, (z - 1.404) * SO + 1.455, -y * SO + DZ];
// corpo scuoiato: 1,80 m
const SM = 1.03;
const TM = (x, y, z) => [x * SM, z * SM, -y * SM];

function scrivi(file, parti, extra = {}) {
  // parti: [{nome, P:[...] (three), T:[...]}]
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const p of parti) for (let i = 0; i < p.P.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p.P[i + c]); mx[c] = Math.max(mx[c], p.P[i + c]); }
  const sc = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 65000;
  const head = { min: mn.map((x) => +x.toFixed(5)), sc, parti: parti.map((p) => ({ n: p.nome, r: p.r, v: p.P.length / 3, i: p.T.length })), ...extra };
  const hj = Buffer.from(JSON.stringify(head), 'utf8');
  const pad4 = (n) => (n + 3) & ~3;
  let size = 8 + pad4(hj.length);
  for (const p of parti) size += pad4(p.P.length * 2) + pad4(p.T.length * 2);
  const buf = Buffer.alloc(size);
  buf.write('ETPZ', 0); buf.writeUInt32LE(hj.length, 4); hj.copy(buf, 8);
  let o = 8 + pad4(hj.length);
  for (const p of parti) {
    const q = new Int16Array(p.P.length);
    for (let i = 0; i < p.P.length; i++) q[i] = Math.round((p.P[i] - mn[i % 3]) / sc) - 32500;
    Buffer.from(q.buffer).copy(buf, o); o += pad4(q.length * 2);
    if (p.P.length / 3 > 65535) throw new Error('troppi vertici in ' + p.nome);
    Buffer.from(new Uint16Array(p.T).buffer).copy(buf, o); o += pad4(p.T.length * 2);
  }
  fs.writeFileSync(file, buf);
  console.log(file.split(/[\\/]/).pop(), 'byte', size, 'parti', parti.length, parti.map((p) => p.nome + ':' + p.P.length / 3).join(' '));
}
function unisci(oggetti, T, nome, r) {
  const P = [], TT = [];
  for (const o of oggetti) {
    const b = P.length / 3;
    for (let i = 0; i < o.P.length; i += 3) P.push(...T(o.P[i], o.P[i + 1], o.P[i + 2]));
    for (const k of o.T) TT.push(k + b);
  }
  return { nome, r, P, T: TT };
}
const arr = (a) => a.map((x) => +x.toFixed(4));

// --- organi
const vasi = {};
for (const [n, linee] of Object.entries(j.curve)) vasi[n] = linee.map((l) => { const o = []; for (let i = 0; i < l.length; i += 3) o.push(...TO(l[i], l[i + 1], l[i + 2])); return arr(o); });
scrivi(DIR + '/mockup-3d-organi.bin', [
  unisci(j.mesh['cuore'], TO, 'cuore'),
  unisci(j.mesh['tronco polmonare'], TO, 'tronco polmonare'),
  unisci(j.mesh['fegato'], TO, 'fegato'),
  unisci(j.mesh['tiroide'], TO, 'tiroide'),
], { vasi });

// --- corpo scuoiato
const VIA = /Malleus|Incus|Stapes|Sinus|cells of ethmoid|Arytenoid|Corniculate|Atlas|Axis|Vertebra|Hyoid|Vomer|Palatine|nasal concha|Ethmoid bone|Lacrimal/;
const ossa = j.mesh['ossa'].filter((o) => !VIA.test(o.n));
const ZONE = ['Base', 'Petto', 'Deltoidi', 'Deltoide posteriore', 'Dorso alto', 'Dorsali', 'Lombari', 'Bicipiti', 'Tricipiti', 'Addome', 'Glutei', 'Quadricipiti', 'Femorali', 'Polpacci'];
const parti = ZONE.map((z, r) => unisci(j.mesh['M:' + z], TM, z, r));
// ossa in due pezzi (stanno sotto i 65535 vertici ciascuno)
const testa = ossa.filter((o) => o.P[2] > 1.3), resto = ossa.filter((o) => o.P[2] <= 1.3);
parti.push(unisci(testa, TM, 'Ossa', -1), unisci(resto, TM, 'Ossa', -1));
scrivi(DIR + '/mockup-3d-muscoli.bin', parti);
