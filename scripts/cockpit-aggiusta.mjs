// Mette nel Cockpit lo stesso calcolo di «Aggiusta la giornata» dell'app
// (src/rs/aggiusta.ts), cosi' la pagina Piano > Pasti mostra «se salto un pasto»
// con le regole vere e non con una copia riscritta a mano.
//
//   node scripts/cockpit-aggiusta.mjs "<percorso del Cockpit.html>"
//
// Va rifatto ogni volta che cambiano le regole in aggiusta.ts. Sostituisce solo
// quello che sta fra /*AGG*/ e /*/AGG*/.

import { rolldown } from 'rolldown'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const qui = dirname(fileURLToPath(import.meta.url)), file = process.argv[2]
if (!file) throw new Error('Manca il percorso del Cockpit.')

// Del telefono serve solo il conto: database e utente restano fuori (macrosFor
// arrotonda come quella vera, in db/diet.ts).
const FINTO = '\0senza-telefono', ENTRATA = '\0entrata'
const senzaTelefono = {
  name: 'senza-telefono',
  resolveId: (id) => (id === 'entrata' ? ENTRATA : /db\/(db|seed|diet)$/.test(id) ? FINTO : null),
  load: (id) => (id === ENTRATA ? `export { calcolaAggiusta, ruoloPasto } from ${JSON.stringify(resolve(qui, '../src/rs/aggiusta.ts'))}`
    : id === FINTO ? `export const db = null, LOCAL_USER_ID = 'local', newId = () => '', nowISO = () => ''
        export const macrosFor = (p, g) => { const k = g / 100, f = (x) => Math.round((x || 0) * k * 10) / 10; return { kcal: Math.round((p.kcal || 0) * k), carbs: f(p.carbs), protein: f(p.protein), fat: f(p.fat) } }` : null),
}
const b = await rolldown({ input: 'entrata', plugins: [senzaTelefono] })
const { output } = await b.generate({ format: 'iife', name: 'AGG', minify: true })
await b.close()
const js = output[0].code.trim()
if (js.includes('</script')) throw new Error('Il calcolo contiene un tag di chiusura.')
const html = readFileSync(file, 'utf8'), a = html.indexOf('/*AGG*/'), z = html.indexOf('/*/AGG*/')
if (a < 0 || z < a || html.indexOf('/*AGG*/', a + 1) >= 0) throw new Error('Nel Cockpit non trovo /*AGG*/ … /*/AGG*/.')
writeFileSync(file, `${html.slice(0, a)}/*AGG*/\n${js}\n${html.slice(z)}`)
console.log(`Calcolo messo nel Cockpit: ${js.length} caratteri.`)
