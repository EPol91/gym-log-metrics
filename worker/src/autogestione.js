// Invio ad Autogestione: il backup di ETP Health resta qui, in Cloudflare KV.
//
// L'app lo manda (POST), lo script dell'autogestione sul PC lo scarica (GET)
// e lo mette in Autogestione/ETP/. Niente Microsoft: un account personale non
// può registrare app senza Azure.
//
// Subito dopo l'app manda anche un riepilogo dei giorni per il Cockpit
// (/autogestione/giorni): il Cockpit chiede /autogestione/stato per sapere se
// c'è qualcosa di nuovo e /autogestione/giorni per riceverlo.
//
// Chi scrive: solo il telefono collegato a WHOOP (il suo codice dispositivo
// ha i token nel KV) e solo dal sito dell'app. Chi legge: solo chi ha
// AUTOGESTIONE_TOKEN, un wrangler secret di Emanuel, mai nel codice.
//
// Gli avvisi delle regole fanno il giro al contrario: li scrive il PC (check-in,
// con AUTOGESTIONE_TOKEN) e li legge il telefono (lo scudo in Oggi).
//
// La tabella degli integratori (il portapillole) fa lo stesso giro: la scrive
// il Cockpit, la legge il telefono. Ogni versione porta l'elenco di quelle da
// cui nasce: se non c'è dentro l'ultima arrivata, viene da una tabella rimasta
// indietro (l'altro PC) e non la sostituisce.
//
// Posta: foglietti JSON di cui resta solo l'ultimo. Le spunte degli integratori
// e i risultati del Lab vanno dal telefono al Cockpit; caffe' ed esami fanno il
// giro al contrario. I kit li scrivono tutti e due: qui si uniscono voce per
// voce, e di ogni voce vale la modifica piu' recente.
//
// Il piano (interruttore RS | EP) lo scrive il Cockpit quando Emanuel lo manda; il
// telefono risponde con cosa ha applicato (piano-esito).

const ORIGINE = 'https://epol91.github.io'
/** Le tabelle su cui si controlla il calo: oltre il 20% in meno il backup è sospetto. */
const DA_CONTROLLARE = ['sessions', 'sets', 'bodyMeasurements', 'foodLogs', 'whoopDays']
const CALO_MAX = 0.2
const GIORNI_TENUTI = 30
/** Un valore KV arriva a 25 MiB: oltre i 20 MB si avvisa, oltre il limite si rifiuta. */
const AVVISO_MB = 20
const LIMITE = 25 * 1024 * 1024

const cors = {
  'Access-Control-Allow-Origin': ORIGINE,
  'Access-Control-Allow-Headers': 'content-type, x-device, x-sha1, x-conti',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
}
// Il Cockpit è un file sul PC (origine `null`): per lui le risposte valgono da
// qualsiasi origine, tanto senza AUTOGESTIONE_TOKEN non si legge niente.
const corsLettura = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-device, x-sha1, x-conti',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
}
const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...cors, ...extra } })
const jsonLettura = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...corsLettura } })
/** Il riepilogo per il Cockpit sta in pochi kB: oltre i 2 MB è un errore. */
const LIMITE_GIORNI = 2 * 1024 * 1024
/** Gli avvisi della settimana sono pochi kB. */
const LIMITE_AVVISI = 200 * 1024
/** Il portapillole più grande è 12 × 10. */
const LIMITE_INTEGRATORI = 100 * 1024
const CELLE_MAX = 120
/** Foglietti che restano solo nell'ultima versione: chi li scrive, e quanto possono pesare. */
const POSTA = {
  prese: { scrive: 'telefono', limite: 200 * 1024 },
  lab: { scrive: 'telefono', limite: 400 * 1024 },
  extra: { scrive: 'pc', limite: 300 * 1024 },
  // Il piano approvato nel Cockpit (interruttore RS | EP), e cosa ne ha fatto il telefono.
  piano: { scrive: 'pc', limite: 400 * 1024 },
  'piano-esito': { scrive: 'telefono', limite: 400 * 1024 },
}
/** Le raccolte che si scrivono da tutte e due le parti. */
const RACCOLTE = ['kit', 'usi', 'prove']
const LIMITE_KIT = 1024 * 1024
const VOCI_MAX = 1000

async function sha1(buf) {
  const h = await crypto.subtle.digest('SHA-1', buf)
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Confronto a tempo costante: il codice non si indovina un carattere alla volta. */
function uguali(a, b) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

const meno = (data, n) => new Date(Date.parse(data + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10)
const domenica = (data) => new Date(data + 'T00:00:00Z').getUTCDay() === 0

async function giorni(env) {
  const out = []
  let cursor
  do {
    const r = await env.WHOOP.list({ prefix: 'backup:', cursor })
    for (const k of r.keys) out.push(k.name.slice(7))
    cursor = r.list_complete ? undefined : r.cursor
  } while (cursor)
  return out.sort()
}

/** Tiene gli ultimi 30 giorni e le domeniche. */
async function pulisci(env, oggi) {
  const dal = meno(oggi, GIORNI_TENUTI - 1)
  let tolti = 0
  for (const d of await giorni(env)) {
    if (d >= dal || domenica(d)) continue
    await env.WHOOP.delete('backup:' + d)
    tolti++
  }
  return tolti
}

/** Scrive solo il telefono collegato a WHOOP, e solo dal sito dell'app. Null se va bene. */
async function scrittore(request, env) {
  if (request.headers.get('origin') !== ORIGINE) return json({ errore: 'origine non ammessa' }, 403)
  const device = request.headers.get('x-device') || ''
  if (device.length < 16 || !(await env.WHOOP.get('tok:' + device))) {
    return json({ errore: 'telefono non collegato a WHOOP', collega: true }, 401)
  }
  return null
}

/** Legge solo chi ha AUTOGESTIONE_TOKEN. */
function lettore(request, env) {
  const h = request.headers.get('authorization') || ''
  const dato = h.startsWith('Bearer ') ? h.slice(7).trim() : ''
  return !!env.AUTOGESTIONE_TOKEN && !!dato && uguali(dato, env.AUTOGESTIONE_TOKEN)
}

async function ricevi(request, env, url) {
  const no = await scrittore(request, env)
  if (no) return no

  const data = url.searchParams.get('data') || ''
  const forza = url.searchParams.get('forza') === '1'
  const atteso = (request.headers.get('x-sha1') || '').toLowerCase()
  let conti
  try { conti = JSON.parse(request.headers.get('x-conti') || '') } catch { conti = null }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !/^[0-9a-f]{40}$/.test(atteso) || !conti || typeof conti !== 'object') {
    return json({ errore: 'richiesta incompleta' }, 400)
  }

  const corpo = await request.arrayBuffer()
  if (corpo.byteLength > LIMITE) return json({ errore: `backup troppo grande (${(corpo.byteLength / 1e6).toFixed(1)} MB, limite 25)` }, 413)
  // Valido e completo: comincia come un backup, finisce con la graffa, ed è
  // identico byte per byte a quello che l'app ha riletto prima di partire.
  const inizio = new TextDecoder().decode(corpo.slice(0, 40))
  const fine = new Uint8Array(corpo.slice(-1))[0]
  if (corpo.byteLength < 200 || !inizio.startsWith('{"format":"gymlog-backup"') || fine !== 0x7d) {
    return json({ errore: 'il file non è un backup di ETP Health' }, 400)
  }
  if (await sha1(corpo) !== atteso) return json({ errore: 'il backup è arrivato incompleto' }, 400)

  // Backup sospetto: molte meno righe dell'ultimo salvato. Non si tocca niente.
  const prima = JSON.parse((await env.WHOOP.get('ag:ultimo')) || 'null')
  if (prima && !forza) {
    const calo = DA_CONTROLLARE
      .map((t) => ({ tabella: t, prima: prima.conti[t] ?? 0, ora: conti[t] ?? 0 }))
      .filter((x) => x.prima >= 10 && x.ora < x.prima * (1 - CALO_MAX))
    if (calo.length) return json({ calo, ultimo: { at: prima.at, data: prima.data } }, 409)
  }

  // La scrittura di una chiave KV è tutta o niente: o resta il vecchio backup
  // del giorno, o c'è il nuovo intero. Un secondo invio nello stesso giorno lo sostituisce.
  const at = new Date().toISOString()
  await env.WHOOP.put('backup:' + data, corpo, { metadata: { at, bytes: corpo.byteLength } })
  await env.WHOOP.put('ag:ultimo', JSON.stringify({ conti, at, data }))
  let tolti = 0
  try { tolti = await pulisci(env, data) } catch { /* riprova al prossimo invio */ }
  const avviso = corpo.byteLength > AVVISO_MB * 1e6 ? `il backup pesa ${(corpo.byteLength / 1e6).toFixed(1)} MB: il limite è 25` : null
  return json({ ok: true, data, bytes: corpo.byteLength, at, tolti, avviso })
}

/**
 * Il riepilogo dei giorni per il Cockpit, mandato dall'app subito dopo il
 * backup. Ne resta uno solo, l'ultimo: tiene tutti i giorni dal 21.07.
 */
async function riceviGiorni(request, env) {
  const no = await scrittore(request, env)
  if (no) return no
  const corpo = await request.text()
  if (corpo.length > LIMITE_GIORNI) return json({ errore: 'riepilogo troppo grande' }, 413)
  let giorni
  try { giorni = JSON.parse(corpo).giorni } catch { giorni = null }
  if (!Array.isArray(giorni) || giorni.some((g) => !g || !/^\d{4}-\d{2}-\d{2}$/.test(g.data))) {
    return json({ errore: 'riepilogo non valido' }, 400)
  }
  const at = new Date().toISOString()
  await env.WHOOP.put('ag:giorni', JSON.stringify({ at, giorni }))
  await env.WHOOP.put('ag:stato', JSON.stringify({ at, giorni: giorni.length, ultimo: giorni[giorni.length - 1]?.data ?? null }))
  return json({ ok: true, at, giorni: giorni.length })
}

/** Dal PC: gli avvisi delle regole scritti dal check-in. */
async function riceviAvvisi(request, env) {
  if (!lettore(request, env)) return jsonLettura({ errore: 'codice non valido' }, 401)
  const corpo = await request.text()
  if (corpo.length > LIMITE_AVVISI) return jsonLettura({ errore: 'avvisi troppo grandi' }, 413)
  let a
  try { a = JSON.parse(corpo) } catch { a = null }
  if (!a || !Array.isArray(a.avvisi) || !/^\d{4}-W\d{2}$/.test(a.settimana || '')) return jsonLettura({ errore: 'avvisi non validi' }, 400)
  const at = new Date().toISOString()
  await env.WHOOP.put('ag:avvisi', JSON.stringify({ ...a, at }))
  return jsonLettura({ ok: true, at, avvisi: a.avvisi.length })
}

/** Al telefono: gli ultimi avvisi, per lo scudo di Oggi. */
async function consegnaAvvisi(request, env) {
  const no = await scrittore(request, env)
  if (no) return no
  const v = await env.WHOOP.get('ag:avvisi')
  if (!v) return json({ errore: 'nessun avviso ancora' }, 404)
  return new Response(v, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors } })
}

const testo = (v, max) => String(v ?? '').trim().slice(0, max)
const isoValida = (v) => typeof v === 'string' && v.length < 40 && !Number.isNaN(Date.parse(v))

/** Dal Cockpit: la tabella degli integratori, uno scomparto per cella. */
async function riceviIntegratori(request, env) {
  if (!lettore(request, env)) return jsonLettura({ errore: 'codice non valido' }, 401)
  const corpo = await request.text()
  if (corpo.length > LIMITE_INTEGRATORI) return jsonLettura({ errore: 'tabella troppo grande' }, 413)
  let t
  try { t = JSON.parse(corpo) } catch { t = null }
  const buona = t && isoValida(t.ver) && Array.isArray(t.storia) && t.storia.every(isoValida) && t.cfg && typeof t.cfg === 'object'
    && Array.isArray(t.celle) && t.celle.length <= CELLE_MAX
    && t.celle.every((c) => c && Number.isInteger(c.n) && c.n >= 1 && c.n <= CELLE_MAX && testo(c.nome, 120))
    && new Set(t.celle.map((c) => c.n)).size === t.celle.length
  if (!buona) return jsonLettura({ errore: 'tabella non valida' }, 400)

  const prima = JSON.parse((await env.WHOOP.get('ag:integratori')) || 'null')
  if (prima && prima.ver !== t.ver && !t.storia.includes(prima.ver)) {
    return jsonLettura({ errore: 'in ETP c\'è una tabella mandata dopo', vecchia: true, ver: prima.ver, at: prima.at, da: prima.da }, 409)
  }
  const at = new Date().toISOString()
  const nomi = (v) => (Array.isArray(v) ? v.slice(0, 12).map((x) => testo(x, 60)) : [])
  await env.WHOOP.put('ag:integratori', JSON.stringify({
    ver: t.ver, at, da: testo(t.da, 20), storia: t.storia.slice(-60),
    cfg: { cols: Number(t.cfg.cols) || 6, rows: Number(t.cfg.rows) || 3, w: Number(t.cfg.w) || 26, h: Number(t.cfg.h) || 16,
      etOn: !!t.cfg.etOn, etC: nomi(t.cfg.etC), etR: nomi(t.cfg.etR) },
    celle: t.celle.map((c) => ({ n: c.n, nome: testo(c.nome, 120), dose: testo(c.dose, 120), momento: testo(c.momento, 60),
      pasto: typeof c.pasto === 'boolean' ? c.pasto : null })),
  }))
  return jsonLettura({ ok: true, ver: t.ver, at, celle: t.celle.length })
}

/**
 * La tabella degli integratori. Al Cockpit (col codice) con l'ora in cui il
 * telefono l'ha letta; al telefono senza, e la prima lettura di ogni versione
 * si segna qui.
 */
async function consegnaIntegratori(request, env) {
  const pc = request.headers.has('authorization')
  if (pc && !lettore(request, env)) return jsonLettura({ errore: 'codice non valido' }, 401)
  if (!pc) {
    const no = await scrittore(request, env)
    if (no) return no
  }
  const rispondi = pc ? jsonLettura : (o, st) => json(o, st, { 'cache-control': 'no-store' })
  const t = JSON.parse((await env.WHOOP.get('ag:integratori')) || 'null')
  if (!t) return rispondi({ errore: 'nessuna tabella ancora' }, 404)
  const letta = JSON.parse((await env.WHOOP.get('ag:integratori-letta')) || 'null')
  if (pc) return rispondi({ ...t, letta: letta?.ver === t.ver ? letta.at : null })
  if (letta?.ver !== t.ver) await env.WHOOP.put('ag:integratori-letta', JSON.stringify({ ver: t.ver, at: new Date().toISOString() }))
  const { storia: _storia, ...resto } = t
  return rispondi(resto)
}

/** Il corpo JSON, se e' un oggetto e sta nel limite; se no null. */
async function corpoJson(request, limite) {
  const t = await request.text()
  if (t.length > limite) return null
  try { const o = JSON.parse(t); return o && typeof o === 'object' && !Array.isArray(o) ? o : null } catch { return null }
}

/** Chi chiama: il PC col codice, o il telefono. Torna l'errore, o come rispondere. */
async function chiChiama(request, env) {
  if (request.headers.has('authorization')) {
    return lettore(request, env) ? { pc: true, rispondi: jsonLettura } : { no: jsonLettura({ errore: 'codice non valido' }, 401) }
  }
  const no = await scrittore(request, env)
  return no ? { no } : { pc: false, rispondi: (o, st) => json(o, st, { 'cache-control': 'no-store' }) }
}

/** Un foglietto: lo scrive uno solo dei due, lo leggono tutti e due. */
async function posta(request, env, nome) {
  const chi = await chiChiama(request, env)
  if (chi.no) return chi.no
  const { scrive, limite } = POSTA[nome], chiave = 'ag:' + nome
  if (request.method === 'GET') {
    const v = JSON.parse((await env.WHOOP.get(chiave)) || 'null')
    return v ? chi.rispondi(v) : chi.rispondi({ errore: 'niente ancora' }, 404)
  }
  if ((scrive === 'pc') !== chi.pc) return chi.rispondi({ errore: 'da qui si legge soltanto' }, 403)
  const o = await corpoJson(request, limite)
  if (!o) return chi.rispondi({ errore: 'foglio non valido' }, 400)
  const at = new Date().toISOString()
  await env.WHOOP.put(chiave, JSON.stringify({ ...o, at }))
  return chi.rispondi({ ok: true, at })
}

/**
 * Kit, kit usati ed esperimenti. Ognuno manda quello che ha e riceve l'unione:
 * per ogni voce vale `mod` piu' recente, e una voce tolta resta segnata
 * `tolto`, se no l'altro la rimanderebbe. Niente si perde neanche se KV ridà
 * per un minuto la versione di prima: chi ce l'ha la rimanda al giro dopo.
 */
async function kit(request, env) {
  const chi = await chiChiama(request, env)
  if (chi.no) return chi.no
  const o = await corpoJson(request, LIMITE_KIT)
  const buone = (a) => a === undefined || (Array.isArray(a) && a.length <= VOCI_MAX && a.every((x) => x && typeof x.id === 'string' && x.id.length < 80 && isoValida(x.mod)))
  if (!o || !RACCOLTE.every((k) => buone(o[k]))) return chi.rispondi({ errore: 'kit non validi' }, 400)
  const prima = JSON.parse((await env.WHOOP.get('ag:kit')) || 'null') || {}
  const unito = {}
  let cambiato = false
  for (const k of RACCOLTE) {
    const m = new Map((prima[k] || []).map((x) => [x.id, x]))
    for (const x of o[k] || []) {
      const p = m.get(x.id)
      if (!p || x.mod > p.mod) { m.set(x.id, x); cambiato = true }
    }
    unito[k] = [...m.values()]
  }
  const at = cambiato ? new Date().toISOString() : prima.at ?? null
  if (cambiato) await env.WHOOP.put('ag:kit', JSON.stringify({ ...unito, at }))
  return chi.rispondi({ ...unito, at })
}

/** Per il Cockpit: l'ora dell'ultimo invio (il pulsante arancione) o i giorni. */
async function consegnaCockpit(request, env, chiave) {
  if (!lettore(request, env)) return jsonLettura({ errore: 'codice non valido' }, 401)
  const v = await env.WHOOP.get(chiave)
  if (!v) return jsonLettura({ errore: 'nessun invio ancora' }, 404)
  return new Response(v, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...corsLettura } })
}

async function consegna(request, env, giorno) {
  if (!lettore(request, env)) return json({ errore: 'codice non valido' }, 401)
  let data = giorno
  if (giorno === 'ultimo') {
    const tutti = await giorni(env)
    data = tutti[tutti.length - 1]
    if (!data) return json({ errore: 'nessun backup ancora' }, 404)
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno)) return json({ errore: 'data non valida' }, 400)
  const corpo = await env.WHOOP.get('backup:' + data, 'arrayBuffer')
  if (!corpo) return json({ errore: `nessun backup del ${data}` }, 404)
  return new Response(corpo, { headers: { 'content-type': 'application/json; charset=utf-8', 'x-backup-data': data } })
}

/** Gestisce /autogestione/…; null se il percorso non è suo. */
export async function autogestione(request, env, url) {
  const p = url.pathname
  if (!p.startsWith('/autogestione/')) return null
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsLettura })
  if (p === '/autogestione/backup' && request.method === 'POST') return ricevi(request, env, url)
  if (p === '/autogestione/giorni' && request.method === 'POST') return riceviGiorni(request, env)
  if (p === '/autogestione/giorni' && request.method === 'GET') return consegnaCockpit(request, env, 'ag:giorni')
  if (p === '/autogestione/avvisi' && request.method === 'POST') return riceviAvvisi(request, env)
  if (p === '/autogestione/avvisi' && request.method === 'GET') return consegnaAvvisi(request, env)
  if (p === '/autogestione/integratori' && request.method === 'POST') return riceviIntegratori(request, env)
  if (p === '/autogestione/integratori' && request.method === 'GET') return consegnaIntegratori(request, env)
  if (p === '/autogestione/kit' && request.method === 'POST') return kit(request, env)
  const foglio = p.slice('/autogestione/'.length)
  if (Object.hasOwn(POSTA, foglio) && (request.method === 'GET' || request.method === 'POST')) return posta(request, env, foglio)
  if (p === '/autogestione/stato' && request.method === 'GET') return consegnaCockpit(request, env, 'ag:stato')
  const m = /^\/autogestione\/backup\/([^/]+)$/.exec(p)
  if (m && request.method === 'GET') return consegna(request, env, m[1])
  return json({ errore: 'percorso sconosciuto' }, 404)
}
