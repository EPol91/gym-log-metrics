import { useEffect, useRef, useState, type CSSProperties } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { luceStudio, montaScena } from './base'
import type { Carta } from '../../scores/riepilogoSettimana'

/**
 * Il riepilogo della domenica (scena 7b del mockup): la settimana a carte,
 * come le storie. Ogni carta entra girando, resta 4,2 secondi, poi passa la
 * mano. Tocco a destra = avanti, a sinistra = indietro. In fondo la spunta
 * e le scintille. Tutti i numeri sono i tuoi, nessun esempio.
 */
const DUR = 4.2

const COLORI: Record<Carta['k'], { fondo: number; carta: string; acc: string }> = {
  apertura: { fondo: 0x2a1f08, carta: '#1d1707', acc: '#d4af37' },
  corpo: { fondo: 0x0a2726, carta: '#0f3634', acc: '#5fd0c4' },
  anello: { fondo: 0x0d2610, carta: '#143318', acc: '#d4af37' },
  barre: { fondo: 0x2b1008, carta: '#3a180d', acc: '#ff8a5c' },
  notti: { fondo: 0x0f1236, carta: '#181d4d', acc: '#8e9be0' },
  fine: { fondo: 0x2a1f08, carta: '#1d1707', acc: '#d4af37' },
}

const virgola = (v: number, d = 1) => v.toFixed(d).replace('.', ',')
const segno = (v: number, d = 1) => (v > 0 ? '+' : v < 0 ? '−' : '±') + virgola(Math.abs(v), d)
const oreMin = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` }
const plur = (n: number, uno: string, tanti: string) => `${n} ${n === 1 ? uno : tanti}`

/** La faccia di una carta (600 × 840): titolo, grafico grande, una riga sotto. */
function disegnaCarta(g: CanvasRenderingContext2D, c: Carta, W = 600, H = 840) {
  const T = COLORI[c.k], acc = T.acc, cx = W / 2
  g.clearRect(0, 0, W, H)
  g.beginPath(); g.roundRect(0, 0, W, H, 30); g.fillStyle = T.carta; g.fill()
  const lu = g.createLinearGradient(0, 0, W, H); lu.addColorStop(0, '#ffffff1c'); lu.addColorStop(0.45, '#ffffff00'); lu.addColorStop(1, '#00000040'); g.fillStyle = lu; g.fill()
  g.strokeStyle = acc + '70'; g.lineWidth = 3; g.beginPath(); g.roundRect(16, 16, W - 32, H - 32, 20); g.stroke()
  g.textAlign = 'center'; g.textBaseline = 'middle'
  const tit = (s: string) => { g.font = '700 30px Figtree, sans-serif'; g.fillStyle = acc; g.fillText(s.split('').join(String.fromCharCode(8202)), cx, 92) }
  const num = (s: string, x: number, y: number, px: number, col = '#f3f1ec') => { g.font = `700 ${px}px 'Playfair Display', Georgia, serif`; g.fillStyle = col; g.fillText(s, x, y) }
  const txt = (s: string, x: number, y: number, px = 26, col = '#c9c4b9', peso = 500) => { g.font = `${peso} ${px}px Figtree, sans-serif`; g.fillStyle = col; g.fillText(s, x, y) }
  /** Una riga che non esce dalla carta: se e' lunga si rimpicciolisce. */
  const riga = (s: string, y: number, px = 24, col = '#c9c4b9') => {
    g.font = `500 ${px}px Figtree, sans-serif`
    const w = g.measureText(s).width
    txt(s, cx, y, w > 500 ? Math.floor(px * 500 / w) : px, col)
  }

  if (c.k === 'apertura') {
    tit('CHECK-IN')
    g.strokeStyle = acc + '55'; g.lineWidth = 2; for (const r of [200, 225]) { g.beginPath(); g.arc(cx, 390, r, 0, Math.PI * 2); g.stroke() }
    txt('SETTIMANA', cx, 262, 28, acc, 700); num(String(c.settimana), cx, 380, 190, acc); txt(c.periodo, cx, 505, 28, '#f3f1ec')
    txt('peso · dieta · allenamento · sonno', cx, 700, 24)
  } else if (c.k === 'corpo') {
    tit('PESO · 8 SETTIMANE')
    const ok = c.pesi.filter((p) => p.kg != null).map((p) => p.kg!)
    // Scala che si adatta: almeno 2 kg di altezza, con un po' d'aria sopra e sotto.
    const mid = (Math.max(...ok) + Math.min(...ok)) / 2, amp = Math.max(2, Math.max(...ok) - Math.min(...ok) + 0.6)
    const lo = mid - amp / 2, hi = mid + amp / 2
    const x0 = 80, x1 = 520, y0 = 560, y1 = 230, ultimo = c.pesi.length - 1
    const X = (i: number) => x0 + i / ultimo * (x1 - x0), Y = (v: number) => y0 - (v - lo) / (hi - lo) * (y0 - y1)
    const passo = amp > 4 ? 1 : 0.5
    g.strokeStyle = '#ffffff14'; g.lineWidth = 2
    for (let v = Math.ceil(lo / passo) * passo; v <= hi; v += passo) { g.beginPath(); g.moveTo(x0, Y(v)); g.lineTo(x1, Y(v)); g.stroke() }
    const pt = c.pesi.map((p, i) => (p.kg == null ? null : { x: X(i), y: Y(p.kg), i })).filter((p) => p != null)
    if (pt.length > 1) {
      const ar = g.createLinearGradient(0, y1, 0, y0); ar.addColorStop(0, acc + '55'); ar.addColorStop(1, acc + '00')
      g.beginPath(); g.moveTo(pt[0].x, y0); pt.forEach((p) => g.lineTo(p.x, p.y)); g.lineTo(pt[pt.length - 1].x, y0); g.closePath(); g.fillStyle = ar; g.fill()
      g.beginPath(); pt.forEach((p, j) => (j ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.strokeStyle = acc; g.lineWidth = 7; g.lineJoin = 'round'; g.stroke()
    }
    pt.forEach((p) => { g.beginPath(); g.arc(p.x, p.y, p.i === ultimo ? 14 : 7, 0, Math.PI * 2); g.fillStyle = p.i === ultimo ? '#f3f1ec' : acc; g.fill() })
    g.beginPath(); g.arc(X(ultimo), Y(c.media), 24, 0, Math.PI * 2); g.strokeStyle = acc; g.lineWidth = 3; g.stroke()
    c.pesi.forEach((p, i) => txt('s' + p.sett, X(i), 600, 20, i === ultimo ? '#f3f1ec' : '#8a857a'))
    num(virgola(c.media), cx, 690, 96)
    riga(c.delta == null ? 'kg · media della settimana' : `kg · ${segno(c.delta)} sulla settimana prima`, 765)
  } else if (c.k === 'anello') {
    tit('DIETA · ADERENZA')
    g.lineCap = 'round'; g.lineWidth = 48
    g.beginPath(); g.arc(cx, 400, 170, 0, Math.PI * 2); g.strokeStyle = '#ffffff16'; g.stroke()
    const k = Math.max(0, Math.min(1, c.aderenza / 100))
    if (k > 0) { g.beginPath(); g.arc(cx, 400, 170, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.strokeStyle = acc; g.stroke() }
    g.lineCap = 'butt'
    const s = String(c.aderenza), px = s.length > 2 ? 120 : 150
    num(s, cx - 18, 395, px); txt('%', cx + (s.length > 2 ? 110 : 95), 415, 44, '#f3f1ec', 700)
    const parti = [
      c.precisione != null ? `precisione ${c.precisione} %` : null,
      c.extra ? plur(c.extra, 'pasto extra', 'pasti extra') : null,
      c.sostituzioni ? plur(c.sostituzioni, 'sostituzione', 'sostituzioni') : null,
    ].filter(Boolean) as string[]
    riga(parti.length ? parti.join(' · ') : 'tutto come il piano', 680, 26)
  } else if (c.k === 'barre') {
    tit('ALLENAMENTO · SERIE')
    const n = c.sedute.length, max = Math.max(...c.sedute.map((s) => s.serie), 1)
    const base = 600, alt = 320, gap = n > 6 ? 10 : 18, w = Math.min(70, (480 - (n - 1) * gap) / n), x0 = cx - (n * w + (n - 1) * gap) / 2
    c.sedute.forEach((s, i) => {
      const h = Math.max(8, s.serie / max * alt), x = x0 + i * (w + gap)
      const gr = g.createLinearGradient(0, base - h, 0, base); gr.addColorStop(0, acc); gr.addColorStop(1, acc + '88')
      g.beginPath(); g.roundRect(x, base - h, w, h, Math.min(12, w / 4)); g.fillStyle = gr; g.fill()
      txt(String(s.serie), x + w / 2, base - h - 26, 28, '#f3f1ec', 700)
      if (s.record) txt('★', x + w / 2, base - h - 62, 30, '#d4af37', 700)
      txt(s.giorno, x + w / 2, base + 30, 22, '#8a857a')
    })
    num(String(c.serie), cx, 700, 96)
    const parti = [
      c.volume != null ? `volume ${c.volume > 0 ? '+' : c.volume < 0 ? '−' : '±'}${Math.abs(c.volume)} %` : null,
      c.record ? `★ ${plur(c.record, 'record', 'record')}` : null,
    ].filter(Boolean) as string[]
    riga(['serie', ...parti].join(' · '), 770)
  } else if (c.k === 'notti') {
    tit(`SONNO · ${plur(c.notti.length, 'NOTTE', 'NOTTI')}`)
    const x0 = 140, lar = 360, y0 = 200, passo = 62, X6 = x0 + 6 / 9 * lar
    g.setLineDash([8, 8]); g.strokeStyle = '#ffffff55'; g.lineWidth = 2; g.beginPath(); g.moveTo(X6, y0 - 16); g.lineTo(X6, y0 + 7 * passo - 10); g.stroke(); g.setLineDash([])
    c.notti.forEach((nt, i) => {
      const y = y0 + i * passo
      txt(nt.giorno, 92, y + 18, 22, '#8a857a')
      if (nt.ore == null) { g.textAlign = 'left'; txt('—', x0 + 6, y + 19, 22, '#8a857a'); g.textAlign = 'center'; return }
      const lg = Math.max(36, Math.min(nt.ore, 9) / 9 * lar)
      g.beginPath(); g.roundRect(x0, y, lg, 36, 18); g.fillStyle = nt.ore < 6 ? '#e0a030' : acc; g.fill()
      g.textAlign = 'left'; txt(oreMin(nt.ore), x0 + lg + 12, y + 19, 20, '#c9c4b9'); g.textAlign = 'center'
    })
    txt('6 h', X6, y0 - 34, 20, '#ffffff88')
    num(oreMin(c.media), cx, 700, 80)
    riga(c.corte ? `media WHOOP · ${plur(c.corte, 'notte', 'notti')} sotto le 6 ore` : 'media WHOOP', 770)
  } else {
    tit('FATTO')
    g.beginPath(); g.arc(cx, 380, 160, 0, Math.PI * 2); g.fillStyle = acc + '22'; g.fill(); g.strokeStyle = acc; g.lineWidth = 12; g.stroke()
    g.beginPath(); g.moveTo(cx - 75, 385); g.lineTo(cx - 20, 440); g.lineTo(cx + 85, 320); g.strokeStyle = acc; g.lineWidth = 26; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke()
    g.lineCap = 'butt'
    txt(`Settimana ${c.settimana} chiusa`, cx, 630, 40, '#f3f1ec', 700); txt('il check-in lo fai nel Cockpit', cx, 690, 24)
  }
}

function retroCarta() {
  const c = document.createElement('canvas'); c.width = 600; c.height = 840; const g = c.getContext('2d')!
  g.beginPath(); g.roundRect(0, 0, 600, 840, 30); g.fillStyle = '#14120d'; g.fill(); g.save(); g.clip()
  g.strokeStyle = '#d4af3722'; g.lineWidth = 2; for (let x = -840; x < 600; x += 26) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 840, 840); g.stroke() }
  g.restore(); g.strokeStyle = '#d4af37'; g.lineWidth = 3; g.beginPath(); g.roundRect(16, 16, 568, 808, 20); g.stroke()
  g.font = "700 120px 'Playfair Display', Georgia, serif"; g.fillStyle = '#d4af37'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ETP', 300, 420)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t
}

export default function Riepilogo3D({ carte, onChiudi }: { carte: Carta[]; onChiudi: () => void }) {
  const el = useRef<HTMLDivElement>(null)
  const barre = useRef<(HTMLElement | null)[]>([])
  const ponte = useRef<{ vai: (n: number) => void; S: { i: number; tI: number; gioca: boolean }; ora: () => number } | null>(null)
  const [gioca, setGioca] = useState(true)
  const [guasto, setGuasto] = useState(false)

  useEffect(() => {
    const box = el.current
    if (!box) return
    let s: ReturnType<typeof montaScena>
    try { s = montaScena(box, { cam: [0, 0.1, 5.4], target: [0, 0.1, 0], fov: 36 }) } catch { setGuasto(true); return }
    const scena = s
    luceStudio(s)
    const fondo = new THREE.Color(0x0a0a09), fondoA = new THREE.Color(0x0a0a09), alone = new THREE.Color(0xd4af37), aloneA = new THREE.Color(0xd4af37)
    s.scene.background = fondo

    const W = 1.66, H = 2.324, geoCorpo = new RoundedBoxGeometry(W, H, 0.045, 4, 0.06), geoFaccia = new THREE.PlaneGeometry(W, H)
    const mRetro = new THREE.MeshStandardMaterial({ map: retroCarta(), transparent: true, alphaTest: 0.5, roughness: 0.35, metalness: 0.2 })
    let mazzo: THREE.Group[] = [], prima = 0
    const butta = (c: THREE.Group) => {
      s.scene.remove(c)
      c.children.forEach((m) => { const mat = (m as THREE.Mesh).material as THREE.MeshStandardMaterial; if (mat !== mRetro) { mat.map?.dispose(); mat.dispose() } })
    }
    const nuova = (c: Carta) => {
      const tela = document.createElement('canvas'); tela.width = 600; tela.height = 840; const g = tela.getContext('2d')!
      disegnaCarta(g, c); const tx = new THREE.CanvasTexture(tela); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8
      document.fonts?.ready.then(() => { if (!scena.vivo) return; disegnaCarta(g, c); tx.needsUpdate = true })
      const gr = new THREE.Group()
      gr.add(new THREE.Mesh(geoCorpo, new THREE.MeshStandardMaterial({ color: new THREE.Color(COLORI[c.k].carta), roughness: 0.45, metalness: 0.1 })))
      const fronte = new THREE.Mesh(geoFaccia, new THREE.MeshStandardMaterial({ map: tx, emissive: 0xffffff, emissiveMap: tx, emissiveIntensity: 0.32, transparent: true, alphaTest: 0.5, roughness: 0.3, metalness: 0.05, envMapIntensity: 0.8 }))
      fronte.position.z = 0.0235; gr.add(fronte)
      const retro = new THREE.Mesh(geoFaccia, mRetro); retro.position.z = -0.0235; retro.rotation.y = Math.PI; gr.add(retro)
      return gr
    }

    // Un alone colorato dietro la carta.
    const ac = document.createElement('canvas'); ac.width = ac.height = 128
    { const g = ac.getContext('2d')!, gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128) }
    const sAlone = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(ac), color: alone, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }))
    sAlone.scale.set(4.2, 4.2, 1); sAlone.position.set(0, 0.12, -1.6); s.scene.add(sAlone)

    // Scintille d'oro che esplodono e ricadono (ultima carta).
    const N = 180, pos = new Float32Array(N * 3), vel: THREE.Vector3[] = []
    const gp = new THREE.BufferGeometry(); gp.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const mp = new THREE.PointsMaterial({ color: 0xead27a, size: 0.035, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
    s.scene.add(new THREE.Points(gp, mp))
    let tBotto = -9
    const botto = (da: [number, number, number]) => {
      tBotto = s.ora(); vel.length = 0
      for (let i = 0; i < N; i++) {
        pos.set(da, i * 3)
        const a = Math.random() * Math.PI * 2, f = 0.8 + Math.random() * 1.6
        vel.push(new THREE.Vector3(Math.cos(a) * f, 1 + Math.random() * 2.2, Math.sin(a) * f * 0.6))
      }
    }
    let attesa = 0
    s.extra.push(() => { clearTimeout(attesa); mazzo.forEach(butta); mRetro.map?.dispose(); mRetro.dispose(); geoCorpo.dispose(); geoFaccia.dispose() })

    // Il motore delle storie.
    const S = { i: 0, tI: 0, gioca: true }
    const vai = (n: number) => {
      S.i = Math.max(0, Math.min(carte.length - 1, n)); S.tI = s.ora()
      barre.current.forEach((b, j) => { if (b) b.style.width = j < S.i ? '100%' : '0' })
      const c = carte[S.i], dir = S.i >= prima ? 1 : -1; prima = S.i
      for (const x of mazzo) if (!x.userData.esce) { x.userData.esce = true; x.userData.dir = dir }
      const nv = nuova(c); nv.userData = { dir, esce: false }
      nv.position.set(2.6 * dir, 0.12, -0.8); nv.rotation.set(0.1, -1.4 * dir, 0.2 * dir); s.scene.add(nv); mazzo.push(nv)
      fondoA.setHex(COLORI[c.k].fondo); aloneA.set(COLORI[c.k].acc)
      clearTimeout(attesa)
      if (c.k === 'fine') attesa = window.setTimeout(() => botto([0, 0.4, 0.3]), 500)
    }
    ponte.current = { vai, S, ora: s.ora }

    s.ticks.push((t, dt) => {
      if (S.gioca) {
        const k = (t - S.tI) / DUR, b = barre.current[S.i]
        if (b) b.style.width = Math.min(100, k * 100) + '%'
        if (k >= 1 && S.i < carte.length - 1) vai(S.i + 1)
      }
      const f = 1 - Math.exp(-dt * 7)
      fondo.lerp(fondoA, 1 - Math.exp(-dt * 3)); alone.lerp(aloneA, 1 - Math.exp(-dt * 3)); sAlone.material.color.copy(alone)
      for (const c of [...mazzo]) {
        const d = c.userData
        const meta = d.esce ? { x: -2.9 * d.dir, y: 0.2, z: -0.9, rx: -0.1, ry: 1.4 * d.dir, rz: -0.3 * d.dir }
          : { x: 0, y: 0.12 + Math.sin(t * 1.1) * 0.025, z: 0, rx: Math.sin(t * 0.5) * 0.05, ry: Math.sin(t * 0.7) * 0.16, rz: 0 }
        c.position.x += (meta.x - c.position.x) * f; c.position.y += (meta.y - c.position.y) * f; c.position.z += (meta.z - c.position.z) * f
        c.rotation.x += (meta.rx - c.rotation.x) * f; c.rotation.y += (meta.ry - c.rotation.y) * f; c.rotation.z += (meta.rz - c.rotation.z) * f
        if (d.esce && Math.abs(c.position.x) > 2.6) { butta(c); mazzo = mazzo.filter((x) => x !== c) }
      }
      const kb = t - tBotto
      if (kb > 2.4) mp.opacity = 0
      else {
        for (let i = 0; i < N; i++) { pos[i * 3] += vel[i].x * dt; pos[i * 3 + 1] += vel[i].y * dt; pos[i * 3 + 2] += vel[i].z * dt; vel[i].y -= dt * 1.6 }
        gp.attributes.position.needsUpdate = true; mp.opacity = Math.max(0, 1 - kb / 2.2)
      }
    })
    vai(0)
    return () => { ponte.current = null; s.smonta() }
  }, [carte])

  const pausa = () => {
    const p = ponte.current; if (!p) return
    p.S.gioca = !p.S.gioca
    // Si riparte da dove era arrivata la barra.
    if (p.S.gioca) p.S.tI = p.ora() - (parseFloat(barre.current[p.S.i]?.style.width ?? '0') || 0) / 100 * DUR
    setGioca(p.S.gioca)
  }
  const daCapo = () => { const p = ponte.current; if (!p) return; p.S.gioca = true; setGioca(true); p.vai(0) }

  const chip: CSSProperties = { background: '#0d0c0acc', backdropFilter: 'blur(6px)' }
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#0a0a09' }}>
      <div ref={el} style={{ position: 'absolute', inset: 0 }} />
      {guasto && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--muted)', fontSize: 13 }}>Il telefono non mostra il 3D.</div>}
      <div style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 10px)', left: 12, right: 12, display: 'flex', gap: 4, zIndex: 3 }}>
        {carte.map((_, j) => (
          <i key={j} style={{ flex: 1, height: 3, borderRadius: 2, background: '#ffffff26', overflow: 'hidden', display: 'block' }}>
            <b ref={(b) => { barre.current[j] = b }} style={{ display: 'block', height: '100%', width: 0, background: 'var(--gold)' }} />
          </i>
        ))}
      </div>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', zIndex: 2 }}>
        <div style={{ flex: 1 }} onClick={() => ponte.current?.vai(ponte.current.S.i - 1)} />
        <div style={{ flex: 2 }} onClick={() => ponte.current?.vai(ponte.current.S.i + 1)} />
      </div>
      <button onClick={onChiudi} aria-label="Chiudi"
        style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 22px)', right: 10, zIndex: 4, width: 36, height: 36, borderRadius: 18, border: 'none', background: '#0d0c0a99', color: '#f3f1ec', fontSize: 18, lineHeight: '36px', padding: 0 }}>✕</button>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 'calc(env(safe-area-inset-bottom) + 14px)', display: 'flex', justifyContent: 'center', gap: 8, zIndex: 4 }}>
        <button className={gioca ? 'chip on' : 'chip'} style={chip} onClick={pausa}>{gioca ? '❚❚ Pausa' : '▶ Avanti'}</button>
        <button className="chip" style={chip} onClick={daCapo}>↺ Da capo</button>
      </div>
    </div>
  )
}
