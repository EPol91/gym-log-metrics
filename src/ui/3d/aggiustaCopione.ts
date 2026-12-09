/**
 * Il copione della scena «Aggiusta la giornata»: chi vola dove e quando.
 *
 * Sta fuori dalla scena 3D (niente three.js qui) perche' i testi servono
 * anche alla pagina. Si ricava tutto dall'anteprima vera: per ogni macro,
 * quello che esce da un pasto (saltato) vola su quelli che crescono.
 */
export type Tripla = [number, number, number] // C, P, G in grammi

export interface ColonnaAggiusta {
  nome: string
  tipo: 'saltato' | 'pasto' | 'fermo' | 'extra'
  prima: Tripla
  dopo: Tripla
}

export interface Volo { m: 0 | 1 | 2; da: number; a: number; g: number; start: number; dur: number }
export interface Fase { inizio: number; grassetto: string; resto: string }

const MACRO = ['Carboidrati', 'Proteine', 'Grassi']
const LETTERA = ['C', 'P', 'G']
const n0 = (v: number) => Math.round(v)

export function copione(col: ColonnaAggiusta[], piano: Tripla, giornata: Tripla) {
  const voli: Volo[] = []
  const fasi: Fase[] = []
  const saltati = col.filter((c) => c.tipo === 'saltato')
  const fuori: Tripla = [0, 1, 2].map((m) => saltati.reduce((s, c) => s + c.prima[m], 0)) as Tripla
  const nomi = saltati.map((c) => c.nome)
  const elenco = nomi.length <= 1 ? (nomi[0] ?? '') : `${nomi.slice(0, -1).join(', ')} e ${nomi[nomi.length - 1]}`
  fasi.push({ inizio: 0, grassetto: `${elenco} ${nomi.length > 1 ? 'saltati' : 'saltato'}`, resto: `: restano fuori C ${n0(fuori[0])} · P ${n0(fuori[1])} · G ${n0(fuori[2])}.` })

  // Il primo volo parte subito: il titolo «saltato» basta un attimo.
  let t = 1.1
  for (const m of [0, 1, 2] as const) {
    const fonti = col.map((c, i) => ({ i, g: c.prima[m] - c.dopo[m] })).filter((x) => x.g >= 1)
    const mete = col.map((c, i) => ({ i, g: c.dopo[m] - c.prima[m] })).filter((x) => x.g >= 1)
    if (!mete.length) continue
    const mosse: { da: number; a: number; g: number }[] = []
    let fi = 0
    for (const d of mete) {
      let resto = d.g
      while (resto >= 1 && fi < fonti.length) {
        const q = Math.min(resto, fonti[fi].g)
        mosse.push({ da: fonti[fi].i, a: d.i, g: q })
        resto -= q; fonti[fi].g -= q
        if (fonti[fi].g < 1) fi++
      }
    }
    // I pezzetti sotto i 2 g non volano: tornano a posto alla fine.
    const visibili = mosse.filter((x) => x.g >= 2)
    if (!visibili.length) continue
    fasi.push({ inizio: t, grassetto: MACRO[m], resto: ': ' + mete.map((d) => `${col[d.i].nome} +${n0(d.g)}`).join(' · ') + '.' })
    visibili.forEach((x, j) => voli.push({ m, da: x.da, a: x.a, g: x.g, start: t + 0.4 + j * 0.55, dur: 1.4 }))
    t += 0.4 + (visibili.length - 1) * 0.55 + 1.4 + 0.6
  }

  const diff = [0, 1, 2].map((m) => piano[m] - giornata[m])
  const pari = diff.every((d) => Math.abs(d) < 1.5)
  const mancanti = [0, 1, 2].filter((m) => diff[m] >= 1.5)
  const tre = (v: Tripla) => `C ${n0(v[0])} · P ${n0(v[1])} · G ${n0(v[2])}`
  fasi.push({
    inizio: t,
    grassetto: pari ? 'Giornata = piano' : 'Giornata',
    resto: pari ? ` · ${tre(giornata)}.`
      : ` · ${tre(giornata)} (piano ${tre(piano)}).`
        + (mancanti.length ? ' Restano fuori ' + mancanti.map((m) => `${LETTERA[m]} ${n0(diff[m])}`).join(' · ') + '.' : ''),
  })
  return { voli, fasi, fine: t }
}
