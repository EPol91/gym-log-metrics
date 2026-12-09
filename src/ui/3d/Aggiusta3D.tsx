import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { montaScena, luceStudio, ombre, scritta } from './base'
import type { ColonnaAggiusta, Fase, Volo } from './aggiustaCopione'

/** Gli stessi colori dei macro del resto di Cibo: carbo, proteine, grassi. */
export const COL_M = [0xffc63d, 0x2ecc71, 0xe74c3c]
const easeIO = (k: number) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2

interface Volando extends Volo {
  stato: 0 | 1 | 2
  mesh?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  scia?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[]
  storia?: [THREE.Vector3, number][]
  p0?: THREE.Vector3
}

/**
 * «Aggiusta la giornata» fatto vedere (scena 4 del mockup): ogni pasto e' una
 * colonna di carbo, proteine e grassi; i blocchi dei pasti saltati volano sugli
 * altri come dice l'anteprima. Parte quando la scena e' sullo schermo e poi
 * ricomincia da sola. `rivedi` che cambia = ricomincia subito.
 */
export default function Aggiusta3D({ colonne, voli, fasi, fine, altezza, rivedi, onFase }: {
  colonne: ColonnaAggiusta[]; voli: Volo[]; fasi: Fase[]; fine: number; altezza: number
  rivedi: number; onFase: (f: number) => void
}) {
  const el = useRef<HTMLDivElement>(null)
  const [rotto, setRotto] = useState(false)
  const fuori = useRef({ rivedi, onFase })
  fuori.current = { rivedi, onFase }
  const chiave = JSON.stringify(colonne)

  useEffect(() => {
    const box = el.current
    if (!box) return
    const N = colonne.length
    const DX = 0.5, x0 = -(N - 1) * DX / 2, STACCO = 0.012
    // Le colonne piu' alte stanno nella scena: i grammi si scalano se serve.
    const piuAlta = Math.max(1, ...colonne.map((c) => Math.max(c.prima[0] + c.prima[1] + c.prima[2], c.dopo[0] + c.dopo[1] + c.dopo[2])))
    const K = Math.min(0.0072, 1.3 / piuAlta)
    const dist = Math.min(1.3, Math.max(0.75, N / 8)) * 0.74
    let s: ReturnType<typeof montaScena>
    try { s = montaScena(box, { cam: [0.2 * dist, 2.9 * dist, 6.4 * dist], target: [0, 0.42, 0], fov: 36 }) } catch { setRotto(true); return }
    const scena = s.scene
    luceStudio(s)
    ombre(s, 3, [3.2, 4.4, 1.4]).intensity = 2.6

    // Blocchi con gli spigoli arrotondati (lucidi, come caramelle).
    const cubo = new RoundedBoxGeometry(1, 1, 1, 4, 0.09); cubo.translate(0, 0.5, 0)
    const pav = new THREE.Mesh(new THREE.PlaneGeometry(N * DX + 0.6, 1.2), new THREE.MeshStandardMaterial({ color: 0x161512, roughness: 0.9, envMapIntensity: 0.5 }))
    pav.rotation.x = -Math.PI / 2; pav.receiveShadow = true; scena.add(pav)
    const mats = COL_M.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.05, envMapIntensity: 0.6 }))
    const tileG = new RoundedBoxGeometry(0.42, 0.02, 0.42, 2, 0.008)
    const col = colonne.map((p, i) => {
      const x = x0 + i * DX
      const tile = new THREE.Mesh(tileG, new THREE.MeshStandardMaterial({ color: 0x2a2823, roughness: 0.7, emissive: 0x000000 }))
      tile.position.set(x, 0.01, 0); tile.receiveShadow = true; scena.add(tile)
      const blocchi = mats.map((m) => {
        const b = new THREE.Mesh(cubo, m)
        b.position.x = x; b.scale.set(0.32, 0.0001, 0.32); b.castShadow = b.receiveShadow = true; scena.add(b)
        return b
      })
      const colore = p.tipo === 'saltato' ? '#e06060' : p.tipo === 'extra' ? '#d4af37' : p.tipo === 'fermo' ? '#8a857a' : '#c9c4b9'
      const nome = scritta(p.nome, { colore, alt: 0.17, maxLargo: DX * 0.96 })
      // Sopra a tutto: il bordo davanti del pavimento non le deve mangiare in cima.
      nome.material.depthTest = false; nome.renderOrder = 10
      nome.position.set(x, -0.1, 0.5); scena.add(nome)
      return { x, tile, blocchi, v: [...p.prima] as number[] }
    })

    let vola: Volando[] = [], t0 = 0
    const togli = (v: Volando) => {
      if (v.mesh) { scena.remove(v.mesh); v.mesh.material.dispose() }
      v.scia?.forEach((x) => { scena.remove(x); x.material.dispose() })
    }
    const avvia = () => {
      for (const v of vola) if (v.stato === 1) togli(v) // «Rivedi» a meta' volo
      t0 = s.ora()
      vola = voli.map((v) => ({ ...v, stato: 0 }))
      colonne.forEach((p, i) => { col[i].v = [...p.prima]; col[i].tile.material.emissive.setHex(0) })
    }
    const altezze = (c: typeof col[number]) => {
      let y = 0
      c.blocchi.forEach((b, k) => {
        const h = Math.max(0.0001, c.v[k] * K)
        b.scale.y = Math.max(0.0001, h - STACCO); b.visible = c.v[k] > 0.5; b.position.y = 0.02 + y; y += h
      })
    }
    const cima = (i: number) => 0.02 + col[i].v.reduce((a, x) => a + Math.max(0, x) * K, 0)
    s.extra.push(() => vola.forEach(togli))

    // Parte solo quando la scena e' davvero sullo schermo; prima resta fermo sul piano.
    let aVista = false
    const oss = new IntersectionObserver(([e]) => { aVista = e.isIntersecting }, { threshold: 0.35 })
    oss.observe(box); s.extra.push(() => oss.disconnect())
    let ultimoRivedi = fuori.current.rivedi, faseOra = -1
    const inizio1 = fasi[1]?.inizio ?? 1.1

    s.ticks.push((t) => {
      if (fuori.current.rivedi !== ultimoRivedi) { ultimoRivedi = fuori.current.rivedi; avvia() }
      if (!aVista && t - t0 < inizio1) t0 = t // fermo sul piano finche' non la guardi
      if (t - t0 > fine + 4.5) avvia() // e poi ricomincia da sola
      const tt = t - t0
      let f = 0
      for (let i = 0; i < fasi.length; i++) if (tt >= fasi[i].inizio) f = i
      if (f !== faseOra) { faseOra = f; fuori.current.onFase(f) }
      if (tt > 0.3) colonne.forEach((p, i) => { if (p.tipo === 'saltato') col[i].tile.material.emissive.setHex(0x501010) })
      for (const v of vola) {
        const k = (tt - v.start) / v.dur
        if (k < 0) continue
        if (v.stato === 0) {
          v.stato = 1; col[v.da].v[v.m] -= v.g
          v.p0 = new THREE.Vector3(col[v.da].x, cima(v.da) + 0.05, 0)
          const mm = mats[v.m].clone(); mm.emissive.setHex(COL_M[v.m]); mm.emissiveIntensity = 0.35
          v.mesh = new THREE.Mesh(cubo, mm)
          v.mesh.scale.set(0.26, Math.max(0.004, v.g * K), 0.26); v.mesh.castShadow = true; scena.add(v.mesh)
          // La scia: copie trasparenti che inseguono il blocco, sempre piu' tenui.
          v.storia = []
          v.scia = [0.7, 0.5, 0.32, 0.16].map((op) => {
            const sc = new THREE.Mesh(cubo, new THREE.MeshBasicMaterial({ color: COL_M[v.m], transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending }))
            sc.scale.copy(v.mesh!.scale); sc.visible = false; scena.add(sc)
            return sc
          })
        }
        if (v.stato === 1 && v.mesh && v.p0 && v.storia && v.scia) {
          const e = easeIO(Math.min(1, k))
          const p1 = new THREE.Vector3(col[v.a].x, cima(v.a) + 0.02, 0)
          const mid = v.p0.clone().lerp(p1, 0.5); mid.y = Math.max(v.p0.y, p1.y) + 0.9
          const a = v.p0.clone().lerp(mid, e), b = mid.clone().lerp(p1, e)
          v.mesh.position.copy(a.lerp(b, e)); v.mesh.rotation.y = e * Math.PI
          v.storia.unshift([v.mesh.position.clone(), v.mesh.rotation.y]); v.storia.length = Math.min(v.storia.length, 13)
          v.scia.forEach((sc, j) => {
            const h = v.storia![(j + 1) * 3]
            sc.visible = !!h && k < 1
            if (h) { sc.position.copy(h[0]); sc.rotation.y = h[1]; sc.scale.setScalar(1 - (j + 1) * 0.12).multiply(v.mesh!.scale) }
          })
          if (k >= 1) { v.stato = 2; togli(v); col[v.a].v[v.m] += v.g }
        }
      }
      // Alla fine ogni colonna va esattamente dove dice l'anteprima (anche i pezzetti che non volano).
      if (f === fasi.length - 1) colonne.forEach((p, i) => { col[i].v = col[i].v.map((x, k) => x + (p.dopo[k] - x) * 0.15) })
      col.forEach(altezze)
    })
    avvia()
    return () => s.smonta()
  }, [chiave]) // eslint-disable-line react-hooks/exhaustive-deps

  if (rotto) return null
  return <div ref={el} aria-hidden style={{ width: '100%', height: altezza }} />
}
