// Corpo MakeHuman (JSON da Blender) → file binario per il mockup:
// posizioni, triangoli, zona muscolo per vertice, spostamenti per le 5 misure.
const fs = require('fs');
const [IN, OUT, ALT = '1.80'] = process.argv.slice(2);
const j = JSON.parse(fs.readFileSync(IN, 'utf8'));
const REG = ['Base', 'Petto', 'Deltoidi', 'Deltoide posteriore', 'Dorso alto', 'Dorsali', 'Lombari', 'Bicipiti', 'Tricipiti', 'Addome', 'Glutei', 'Quadricipiti', 'Femorali', 'Polpacci'];
const MIS = ['torace', 'vita', 'braccio', 'coscia', 'polp'];

// vertici tenuti: corpo + occhi
const tieni = new Set([...j.gruppi.body, ...(j.gruppi['helper-l-eye'] || []), ...(j.gruppi['helper-r-eye'] || [])]);
const nuovo = new Int32Array(j.n).fill(-1); let nV = 0;
for (let i = 0; i < j.n; i++) if (tieni.has(i)) nuovo[i] = nV++;
// Blender (z su, davanti -y) → three (y su, davanti +z), altezza fissata
let ymax = 0; for (const i of j.gruppi.body) ymax = Math.max(ymax, j.base[i * 3 + 2]);
const s = Number(ALT) / ymax;
const T = (p) => [p[0] * s, p[2] * s, -p[1] * s];
const pos = new Float32Array(nV * 3), mor = new Float32Array(nV * 15), osso = new Int16Array(nV);
for (let i = 0; i < j.n; i++) {
  const k = nuovo[i]; if (k < 0) continue;
  const p = T([j.base[i * 3], j.base[i * 3 + 1], j.base[i * 3 + 2]]);
  pos.set(p, k * 3); osso[k] = j.osso[i];
}
const tri = [];
for (const f of j.facce) {
  if (f.some((v) => nuovo[v] < 0)) continue;
  for (let t = 1; t + 1 < f.length; t++) tri.push(nuovo[f[0]], nuovo[f[t]], nuovo[f[t + 1]]);
}
// normali (pesate per area)
const nor = new Float32Array(nV * 3);
for (let t = 0; t < tri.length; t += 3) {
  const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
  const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
  const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  for (const v of [a, b, c]) { nor[v * 3] += nx; nor[v * 3 + 1] += ny; nor[v * 3 + 2] += nz; }
}
for (let v = 0; v < nV; v++) { const l = Math.hypot(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]) || 1; nor[v * 3] /= l; nor[v * 3 + 1] /= l; nor[v * 3 + 2] /= l; }

// ossa (posate) in coordinate three
const O = {}; for (const [k, [h, t]] of Object.entries(j.ossa)) O[k] = [T(h), T(t)];
const ON = j.nomiOssa;
const S = O.upperarm_l[0], E = O.lowerarm_l[0], H = O.thigh_l[0], K = O.calf_l[0], A = O.foot_l[0];
const NECK = O.neck_01[0];

// spostamenti per misura, normalizzati a «+100 % di circonferenza»
const segDist = (p, a, b) => { // offset dal segmento a-b
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
  return [ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t];
};
const asse = {
  torace: (p) => [p[0], 0, p[2] - 0.0],
  vita: (p) => [p[0], 0, p[2] - 0.0],
  braccio: (p) => p[0] > 0 ? segDist(p, O.upperarm_l[0], O.upperarm_l[1]) : segDist(p, O.upperarm_r[0], O.upperarm_r[1]),
  coscia: (p) => p[0] > 0 ? segDist(p, O.thigh_l[0], O.thigh_l[1]) : segDist(p, O.thigh_r[0], O.thigh_r[1]),
  polp: (p) => p[0] > 0 ? segDist(p, O.calf_l[0], O.calf_l[1]) : segDist(p, O.calf_r[0], O.calf_r[1]),
};
const info = {};
MIS.forEach((m, mi) => {
  const D = j.delta[m];
  let sw = 0, sr = 0;
  const dd = new Float32Array(nV * 3);
  for (let i = 0; i < j.n; i++) {
    const k = nuovo[i]; if (k < 0) continue;
    const d = [D[i * 3] * s, D[i * 3 + 2] * s, -D[i * 3 + 1] * s]; // stesso cambio di assi
    dd.set(d, k * 3);
    const l = Math.hypot(...d); if (l < 1e-5) continue;
    const r = asse[m]([pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]), rl = Math.hypot(...r) || 1;
    sr += l * ((d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / rl) / rl; sw += l;
  }
  const rel = sr / sw; // crescita relativa media del raggio con il target a 1
  info[m] = rel;
  for (let k = 0; k < nV; k++) for (let c = 0; c < 3; c++) mor[k * 15 + mi * 3 + c] = dd[k * 3 + c] / rel;
});

// zone dei muscoli
const reg = new Uint8Array(nV);
const R = (n) => REG.indexOf(n);
const ha = (k, ...nomi) => nomi.some((n) => ON[osso[k]] === n || ON[osso[k]] === n + '_l' || ON[osso[k]] === n + '_r');
for (let k = 0; k < nV; k++) {
  const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2], ax = Math.abs(x);
  const nx = nor[k * 3], ny = nor[k * 3 + 1], nz = nor[k * 3 + 2];
  const fuori = x > 0 ? nx : -nx; // verso l'esterno del corpo
  let r = 'Base';
  // braccio: posizione lungo spalla → gomito
  const sa = x > 0 ? O.upperarm_l : O.upperarm_r;
  const ab = [sa[1][0] - sa[0][0], sa[1][1] - sa[0][1], sa[1][2] - sa[0][2]], L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const tB = ((x - sa[0][0]) * ab[0] + (y - sa[0][1]) * ab[1] + (z - sa[0][2]) * ab[2]) / L2;
  const dB = Math.hypot(...segDist([x, y, z], sa[0], sa[1]));
  const braccio = ha(k, 'upperarm', 'lowerarm', 'clavicle') || (ha(k, 'spine_03') && ax > S[0] * 0.78 && y > S[1] - 0.16);
  if (braccio) {
    const dS = Math.hypot(ax - S[0], y - S[1], z - S[2]);
    if (tB > 0.3 && tB < 0.96 && dB < 0.085 && !ha(k, 'clavicle')) r = nz >= 0.05 ? 'Bicipiti' : 'Tricipiti';
    else if (tB <= 0.3 && dS < 0.14 && (fuori > -0.2 || ny > 0.3)) r = nz < -0.3 ? 'Deltoide posteriore' : 'Deltoidi';
  }
  const tronco = ha(k, 'spine_01', 'spine_02', 'spine_03', 'pelvis', 'clavicle', 'neck_01');
  if (r === 'Base' && tronco) {
    const davanti = nz > 0.12 && z > -0.02, dietro = nz < -0.1;
    const pecBasso = S[1] - 0.15 + Math.max(0, ax - 0.01) * 0.45;
    if (davanti && ax < S[0] * 0.93 && y < S[1] + 0.02 && y > pecBasso && !ha(k, 'neck_01')) r = 'Petto';
    else if (davanti && y > H[1] + 0.03 && y <= pecBasso && ax < 0.14) r = 'Addome';
    // dorso alto (trapezio e romboidi): fascia in alto + rombo al centro che scende tra le scapole
    else if ((dietro || ny > 0.55) && y < NECK[1] + 0.08 && ax < S[0] && !(ha(k, 'neck_01') && y > NECK[1] + 0.03)
      && (y > S[1] - 0.05 || (y > S[1] - 0.26 && ax < 0.03 + (y - (S[1] - 0.26)) * 0.55))) r = 'Dorso alto';
    else if (dietro && y > H[1] + 0.07 && y < H[1] + 0.24 && ax < 0.065) r = 'Lombari';
    else if ((dietro || fuori > 0.55) && y > H[1] + 0.12 && y <= S[1] - 0.05 && ax > 0.04) r = 'Dorsali';
    else if (dietro && y < H[1] + 0.05 && y > H[1] - 0.14) r = 'Glutei';
  }
  if (r === 'Base' && ha(k, 'thigh', 'pelvis')) {
    if (nz < -0.05 && y > H[1] - 0.14 && y < H[1] + 0.05) r = 'Glutei';
    else if (ha(k, 'thigh') && y > K[1] + 0.07) r = nz > -0.35 ? 'Quadricipiti' : 'Femorali';
  }
  if (r === 'Base' && ha(k, 'calf') && y > A[1] + 0.12 && y < K[1] - 0.02 && nz < 0.15) r = 'Polpacci';
  reg[k] = R(r);
}

// scrittura: intestazione, pos f32, mor i16 (0,1 mm), ind u16, reg u8
const nI = tri.length;
const Q = 1e4, morQ = new Int16Array(nV * 15);
let mmax = 0; for (let i = 0; i < mor.length; i++) { mmax = Math.max(mmax, Math.abs(mor[i])); morQ[i] = Math.round(mor[i] * Q); }
if (mmax * Q > 32767) throw new Error('spostamento troppo grande: ' + mmax);
const pad4 = (n) => (n + 3) & ~3;
const size = 16 + nV * 12 + nV * 30 + pad4(nI * 2) + pad4(nV);
const buf = Buffer.alloc(size); let o = 0;
buf.write('ETPC', 0); buf.writeUInt32LE(nV, 4); buf.writeUInt32LE(nI, 8); buf.writeUInt32LE(Q, 12); o = 16;
Buffer.from(pos.buffer).copy(buf, o); o += nV * 12;
Buffer.from(morQ.buffer).copy(buf, o); o += nV * 30;
Buffer.from(new Uint16Array(tri).buffer).copy(buf, o); o += pad4(nI * 2);
Buffer.from(reg.buffer).copy(buf, o);
fs.writeFileSync(OUT, buf);
const cnt = {}; for (const r of reg) cnt[REG[r]] = (cnt[REG[r]] || 0) + 1;
console.log('vertici', nV, 'triangoli', nI / 3, 'byte', size, 'scala', s.toFixed(4), 'mor max cm', (mmax * 100).toFixed(1));
console.log('crescita relativa per target a 1:', Object.entries(info).map(([k, v]) => k + ' ' + (v * 100).toFixed(1) + '%').join(', '));
console.log(Object.entries(cnt).map(([k, v]) => k + ':' + v).join(' '));
