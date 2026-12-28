// Lab › Ricostituzione: i flaconi sciolti che salvi. Si scrive solo quando
// premi tu (salva, segna dose, finito): l'app non aggiunge niente da sola.

import { db, newId, nowISO } from './db'
import { LOCAL_USER_ID } from './seed'
import type { Flacone } from './schema'

const U = LOCAL_USER_ID

export type NuovoFlacone = Omit<Flacone, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'fatte'>

/** Quelli ancora in uso, l'ultimo sciolto per primo. */
export async function flaconiAperti(): Promise<Flacone[]> {
  return (await db.flaconi.toArray())
    .filter((f) => f.userId === U && !f.deleted && !f.finito)
    .sort((a, b) => b.sciolto.localeCompare(a.sciolto) || b.createdAt.localeCompare(a.createdAt))
}

export async function salvaFlacone(f: NuovoFlacone): Promise<string> {
  const ts = nowISO(), id = newId()
  await db.flaconi.add({ ...f, id, userId: U, createdAt: ts, updatedAt: ts, fatte: 0 })
  return id
}

export async function cambiaFlacone(id: string, cambi: Partial<Flacone>): Promise<void> {
  await db.flaconi.update(id, { ...cambi, updatedAt: nowISO() })
}
