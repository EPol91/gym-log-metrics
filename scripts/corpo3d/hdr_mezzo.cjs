// Radiance .hdr (RGBE, RLE) → metà larghezza e altezza, scritto piatto (senza RLE)
const fs = require('fs');
const [IN, OUT] = process.argv.slice(2);
const b = fs.readFileSync(IN);
let o = 0; const riga = () => { let s = ''; while (b[o] !== 0x0a) s += String.fromCharCode(b[o++]); o++; return s; };
const testa = []; let l; while ((l = riga()) !== '') testa.push(l); const dim = riga();
const m = dim.match(/-Y (\d+) \+X (\d+)/); const H = +m[1], W = +m[2];
const f = new Float32Array(W * H * 3), sc = new Uint8Array(W * 4);
for (let y = 0; y < H; y++) {
  if (b[o] !== 2 || b[o + 1] !== 2) throw new Error('scanline non RLE');
  o += 4;
  for (let c = 0; c < 4; c++) {
    let x = 0;
    while (x < W) {
      let n = b[o++];
      if (n > 128) { n -= 128; const v = b[o++]; while (n--) sc[(x++) * 4 + c] = v; } else { while (n--) sc[(x++) * 4 + c] = b[o++]; }
    }
  }
  for (let x = 0; x < W; x++) { const e = sc[x * 4 + 3]; const k = e ? Math.pow(2, e - 136) : 0; for (let c = 0; c < 3; c++) f[(y * W + x) * 3 + c] = sc[x * 4 + c] * k; }
}
const W2 = W / 2, H2 = H / 2, out = Buffer.alloc(W2 * H2 * 4);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const p = [0, 0, 0];
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) for (let c = 0; c < 3; c++) p[c] += f[((y * 2 + dy) * W + x * 2 + dx) * 3 + c] / 4;
  const mx = Math.max(...p), i = (y * W2 + x) * 4;
  if (mx < 1e-32) continue;
  const e = Math.ceil(Math.log2(mx) + 1e-9), k = 256 / Math.pow(2, e);
  out[i] = Math.min(255, Math.floor(p[0] * k)); out[i + 1] = Math.min(255, Math.floor(p[1] * k)); out[i + 2] = Math.min(255, Math.floor(p[2] * k)); out[i + 3] = e + 128;
}
fs.writeFileSync(OUT, Buffer.concat([Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ' + H2 + ' +X ' + W2 + '\n'), out]));
console.log('da', W, H, 'a', W2, H2, 'byte', out.length);
