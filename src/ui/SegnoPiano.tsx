// Il segno del piano, come si vede a schermo.
//
// Con RS e' il virus, che sta gia' scritto dentro i nomi. Con EP e'
// l'enneagramma di Emanuel: nei dati il 🦠 resta (e' il segno interno di «riga
// del piano», vedi rs/fonte.ts), ma chi guarda vede il suo simbolo.

import { Fragment, useId } from 'react'
import { conEp, giornataMia } from '../rs/fonte'

const punto = (i: number) => {
  const a = ((i * 40 - 90) * Math.PI) / 180
  return `${(12 + 9.9 * Math.cos(a)).toFixed(2)} ${(12 + 9.9 * Math.sin(a)).toFixed(2)}`
}
const giro = (punti: number[]) => `M${punti.map(punto).join('L')}z`
/** Il triangolo 9-3-6 e la figura 1-4-2-8-5-7, sui nove punti del cerchio. */
const LINEE = giro([0, 3, 6]) + giro([1, 4, 2, 8, 5, 7])

/** L'enneagramma. `sfumato` = l'oro del disegno originale; senza, il colore di chi lo contiene. */
export function Enneagramma({ size = 23, tratto = 1.15, sfumato }: { size?: number | string; tratto?: number; sfumato?: boolean }) {
  const id = useId()
  return (
    <svg className="ennea" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={sfumato ? `url(#${id})` : 'currentColor'}
      strokeLinejoin="round" aria-hidden="true">
      {sfumato && (
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="21" y2="21">
            <stop offset="0" stopColor="#b98214" /><stop offset=".28" stopColor="#fbe88f" />
            <stop offset=".55" stopColor="#d4af37" /><stop offset=".78" stopColor="#f3dc74" /><stop offset="1" stopColor="#b98214" />
          </linearGradient>
        </defs>
      )}
      <circle cx="12" cy="12" r="10.9" strokeWidth={tratto} />
      <path d={LINEE} strokeWidth={tratto * 0.85} />
    </svg>
  )
}

/** Il segno in mezzo a un testo: un po' piu' alto delle lettere, senno' le linee si impastano. */
const Inline = () => <span className="segno-ep"><Enneagramma size="1.25em" tratto={1.3} /></span>

/** Il segno dove con RS non c'e' niente: compare solo con EP. */
export const SegnoEp = () => (conEp() ? <Inline /> : null)

/** Un nome o una riga del piano: con RS com'e' scritto, con EP il 🦠 diventa l'enneagramma. */
export function Nome({ testo }: { testo: string }) {
  if (!conEp()) return <>{testo}</>
  return <>{giornataMia(testo).split(/🦠\s*/u).map((p, i) => <Fragment key={i}>{i > 0 && <Inline />}{p}</Fragment>)}</>
}
