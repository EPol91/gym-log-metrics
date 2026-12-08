// Costruisce le scene 3D del Cockpit: node scripts/cockpit3d/build.mjs [cartella di uscita]
// Esce in <Cockpit>/3d: cockpit3d.js (three.js + scene, un file classico: va anche da file://)
// e un f-<nome>.js per ogni modello (i dati in base64, caricati solo quando servono).
import { build } from 'vite'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const qui = dirname(fileURLToPath(import.meta.url))
const radice = resolve(qui, '../..')
const uscita = process.argv[2] ?? resolve(radice, '../2. EP COCKPIT/3d')
mkdirSync(uscita, { recursive: true })

await build({
  root: radice,
  configFile: false,
  logLevel: 'warn',
  publicDir: false,
  build: {
    outDir: uscita,
    emptyOutDir: false,
    minify: true,
    lib: { entry: resolve(qui, 'index.ts'), formats: ['iife'], name: 'C3D', fileName: () => 'cockpit3d.js' },
  },
})

for (const nome of ['mockup-3d-corpo.bin', 'mockup-3d-muscoli.bin', 'mockup-3d-organi.bin', 'mockup-3d-studio.hdr']) {
  const b64 = readFileSync(resolve(radice, 'public', nome)).toString('base64')
  writeFileSync(resolve(uscita, `f-${nome}.js`), `(window.C3D_FILE=window.C3D_FILE||{})[${JSON.stringify(nome)}]="data:application/octet-stream;base64,${b64}";\n`)
}
writeFileSync(resolve(uscita, 'LEGGIMI.txt'), `Scene 3D del Cockpit (generate, non modificare a mano).
Sorgente: ETP HEALTH/scripts/cockpit3d — rifare con: node scripts/cockpit3d/build.mjs
Crediti: corpo MakeHuman (CC0); organi e muscoli da Z-Anatomy (CC BY-SA 4.0), basato su
BodyParts3D © The Database Center for Life Science (CC BY-SA 2.1 JP); luce da studio Poly Haven (CC0).
I file f-mockup-3d-organi.bin.js e f-mockup-3d-muscoli.bin.js restano CC BY-SA.
`)
console.log('Scene 3D del Cockpit in', uscita)
