import { lazy, Suspense } from 'react'
import { perLato, bilanciere, dischiDisponibili } from './Dischi'

/** La scena 3D si scarica solo quando serve; se il pezzo non arriva non si vede niente (i numeri restano sotto). */
const Bilanciere3D = lazy(() => import('./3d/Bilanciere3D').catch(() => ({ default: () => null })))

const n = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',')

/**
 * Il massimale stimato fatto coi dischi veri (scena 5): quelli della tua
 * palestra e la barra come l'hai impostata nel calcolo dischi.
 * Con `primaKg` e' un record: i dischi nuovi entrano con le scintille.
 */
export function BilanciereScena({ kg, primaKg, nome, altezza = 230 }: {
  kg: number; primaKg?: number; nome?: string; altezza?: number
}) {
  const barra = bilanciere(), lista = dischiDisponibili()
  const { dischi } = perLato(kg, barra, lista)
  if (!dischi.length) return null
  const prima = primaKg != null ? perLato(primaKg, barra, lista).dischi : undefined
  // Raggruppati: «2 × 25» si legge, «25 25» si conta.
  const gruppi = dischi.reduce<{ d: number; q: number }[]>((a, d) => {
    const u = a[a.length - 1]
    if (u && u.d === d) u.q++; else a.push({ d, q: 1 })
    return a
  }, [])

  return (
    <div className="card" style={{ margin: 0, padding: 0, overflow: 'hidden' }}>
      <Suspense fallback={<div style={{ height: altezza }} />}>
        <Bilanciere3D dischi={dischi} prima={prima} altezza={altezza}
          scritta={nome ? [nome, `${n(kg)} kg`] : undefined} />
      </Suspense>
      <div className="muted small" style={{ padding: '0 12px 10px', fontVariantNumeric: 'tabular-nums' }}>
        Massimale {n(kg)} kg coi tuoi dischi, per lato: {gruppi.map((g) => `${g.q > 1 ? `${g.q} × ` : ''}${n(g.d)}`).join(' + ')}
        {barra > 0 ? ` · barra ${n(barra)} kg` : ' · barra non contata'}
      </div>
    </div>
  )
}
