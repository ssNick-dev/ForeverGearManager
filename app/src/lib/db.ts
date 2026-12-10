import { normalizeCharacter } from './importer'
import type { Snapshot } from './types'

// Everything is stored in this browser's IndexedDB. Nothing is uploaded.
const DB_NAME = 'wim'
const STORE = 'snapshots'
/** Older snapshots per character are trimmed beyond this many. */
const HISTORY_PER_CHARACTER = 10

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'uid' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

export async function loadSnapshots(): Promise<Snapshot[]> {
  const db = await open()
  const tx = db.transaction(STORE, 'readonly')
  const request = tx.objectStore(STORE).getAll()
  await done(tx)
  db.close()
  // Snapshots stored before last names were understood get the same treatment as new imports.
  return (request.result as Snapshot[]).map((s) => ({ ...s, character: normalizeCharacter(s.character) }))
}

export async function saveSnapshots(snapshots: Snapshot[]): Promise<void> {
  const db = await open()
  const tx = db.transaction(STORE, 'readwrite')
  const store = tx.objectStore(STORE)
  for (const snapshot of snapshots) store.put(snapshot)
  await done(tx)
  db.close()
  await trimHistory()
}

export async function deleteCharacter(key: string): Promise<void> {
  const all = await loadSnapshots()
  const db = await open()
  const tx = db.transaction(STORE, 'readwrite')
  for (const snapshot of all) {
    if (snapshot.character.key === key) tx.objectStore(STORE).delete(snapshot.uid)
  }
  await done(tx)
  db.close()
}

async function trimHistory(): Promise<void> {
  const all = await loadSnapshots()
  const stale: string[] = []
  for (const group of groupByCharacter(all).values()) {
    stale.push(...group.slice(HISTORY_PER_CHARACTER).map((s) => s.uid))
  }
  if (stale.length === 0) return
  const db = await open()
  const tx = db.transaction(STORE, 'readwrite')
  for (const uid of stale) tx.objectStore(STORE).delete(uid)
  await done(tx)
  db.close()
}

/** Snapshots per character, newest first. */
export function groupByCharacter(snapshots: Snapshot[]): Map<string, Snapshot[]> {
  const groups = new Map<string, Snapshot[]>()
  for (const snapshot of snapshots) {
    const list = groups.get(snapshot.character.key) ?? []
    list.push(snapshot)
    groups.set(snapshot.character.key, list)
  }
  for (const list of groups.values()) list.sort((a, b) => b.exportedAt - a.exportedAt)
  return groups
}
