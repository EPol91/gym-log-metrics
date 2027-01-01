// Lo sblocco con l'impronta (o il codice del telefono) per una pagina privata.
// La finestra e' di Android: qui arriva solo l'esito. Il plugin nativo sta in
// android/…/Lucchetto.java.

export type Esito = { ok: true } | { ok: false; motivo: 'annullato' | 'senza-blocco' | 'errore'; testo?: string }

interface Plugin {
  sblocca(o: { titolo: string }): Promise<Esito>
  nascondiAnteprima(o: { si: boolean }): Promise<void>
}

interface Ponte { isNativePlatform?: () => boolean; Plugins?: Record<string, Plugin> }
// Il ponte iniettato dal guscio, non quello importato: e' l'unico che parla col nativo.
const ponte = () => (globalThis as unknown as { Capacitor?: Ponte }).Capacitor
const plugin = () => ponte()?.Plugins?.Lucchetto ?? null

/**
 * 'pronto'  — app con lo sblocco: si chiede l'impronta.
 * 'vecchia' — app installata prima del lucchetto: la pagina resta com'era,
 *             altrimenti i flaconi sarebbero irraggiungibili fino all'aggiornamento.
 * 'browser' — fuori dall'app non c'e' impronta da chiedere: resta chiusa.
 */
export function statoLucchetto(): 'pronto' | 'vecchia' | 'browser' {
  if (plugin()) return 'pronto'
  return ponte()?.isNativePlatform?.() ? 'vecchia' : 'browser'
}

export async function sblocca(titolo: string): Promise<Esito> {
  try {
    return (await plugin()?.sblocca({ titolo })) ?? { ok: false, motivo: 'errore' }
  } catch (e) {
    return { ok: false, motivo: 'errore', testo: e instanceof Error ? e.message : undefined }
  }
}

export function nascondiAnteprima(si: boolean): void {
  void plugin()?.nascondiAnteprima({ si }).catch(() => { /* resta l'anteprima normale */ })
}
