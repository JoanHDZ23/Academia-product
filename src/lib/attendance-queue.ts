/**
 * A1 — Cola offline del pase de lista (localStorage; el volumen es pequeño).
 *
 *  - UNA entrada por sesión y usuario: el último guardado reemplaza al anterior.
 *  - Se encola SOLO si no hubo red (NetworkError). Un 4xx se descarta y se muestra;
 *    un 401 se conserva hasta que la persona vuelva a iniciar sesión.
 *  - flush() solo envía las entradas del usuario actual (equipos compartidos).
 *  - Entradas de más de 7 días se descartan (y se avisa).
 *  - El servidor usa `clientSavedAt` para que una cola vieja no pise un guardado
 *    posterior hecho desde otro equipo.
 * Sin imports a propósito: se prueba con `node --test`.
 */

export const QUEUE_KEY = 'academia:attendance-queue:v1'
export const QUEUE_EVENT = 'academia:queue-changed'
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export type QueueBody = {
  sessionId: string
  clientSavedAt: string
  confirmaciones: Array<{ estudianteUserId: string; estado: string; observaciones?: string }>
}

export type QueueEntry = {
  sessionId: string
  userId: string
  companyId: string
  body: QueueBody
  clientSavedAt: string
  tries: number
  lastError?: string
  /** Para mostrar: "Matemáticas · 6A · 07:00". */
  label?: string
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function storage(): StorageLike | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

export function readQueue(store: StorageLike | null = storage()): QueueEntry[] {
  if (!store) return []
  try {
    const list = JSON.parse(store.getItem(QUEUE_KEY) || '[]') as unknown
    return Array.isArray(list) ? (list as QueueEntry[]).filter((e) => e && e.sessionId && e.userId && e.body) : []
  } catch { return [] }
}

function writeQueue(list: QueueEntry[], store: StorageLike | null = storage()) {
  if (!store) return
  try { store.setItem(QUEUE_KEY, JSON.stringify(list)) } catch { /* almacenamiento lleno o bloqueado */ }
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(QUEUE_EVENT))
  }
}

/** Reemplaza la entrada de la misma sesión y usuario (pura). */
export function upsertEntry(list: QueueEntry[], entry: QueueEntry): QueueEntry[] {
  return [...list.filter((e) => !(e.sessionId === entry.sessionId && e.userId === entry.userId)), entry]
}

export function isExpired(entry: Pick<QueueEntry, 'clientSavedAt'>, now = Date.now()): boolean {
  const t = Date.parse(entry.clientSavedAt)
  return !Number.isFinite(t) || now - t > MAX_AGE_MS
}

/**
 * Qué hacer con una entrada según el error al enviarla:
 *  - 'keep': sin red o sesión vencida (401): se reintenta después.
 *  - 'drop': el servidor la rechazó (4xx/5xx con mensaje): se descarta y se avisa.
 */
export function classifyError(err: unknown): 'keep' | 'drop' {
  const e = err as { name?: string; status?: number } | null
  if (e?.name === 'NetworkError') return 'keep'
  if (e?.status === 401) return 'keep'
  if (typeof e?.status === 'number' && e.status >= 500) return 'keep'
  return 'drop'
}

export function enqueue(entry: Omit<QueueEntry, 'tries'> & { tries?: number }, store: StorageLike | null = storage()) {
  writeQueue(upsertEntry(readQueue(store), { tries: 0, ...entry }), store)
}

export function removeEntry(sessionId: string, userId: string, store: StorageLike | null = storage()) {
  writeQueue(readQueue(store).filter((e) => !(e.sessionId === sessionId && e.userId === userId)), store)
}

export function pendingSessions(userId: string, store: StorageLike | null = storage()): Set<string> {
  return new Set(readQueue(store).filter((e) => e.userId === userId).map((e) => e.sessionId))
}

export function pendingEntry(sessionId: string, userId: string, store: StorageLike | null = storage()): QueueEntry | undefined {
  return readQueue(store).find((e) => e.sessionId === sessionId && e.userId === userId)
}

export function count(userId: string, store: StorageLike | null = storage()): number {
  return readQueue(store).filter((e) => e.userId === userId).length
}

export type FlushResult = { sent: QueueEntry[]; dropped: Array<QueueEntry & { reason: string }>; kept: number }

let flushing: Promise<FlushResult> | null = null

/**
 * Envía las entradas del usuario actual, una por una. Si falta la red, para y
 * conserva el resto. Nunca corre dos veces a la vez.
 */
export function flush(userId: string, send: (body: QueueBody) => Promise<unknown>, store: StorageLike | null = storage(), now = Date.now()): Promise<FlushResult> {
  if (flushing) return flushing
  flushing = (async () => {
    const result: FlushResult = { sent: [], dropped: [], kept: 0 }
    const mine = readQueue(store).filter((e) => e.userId === userId)
    for (const entry of mine) {
      if (isExpired(entry, now)) {
        removeEntry(entry.sessionId, userId, store)
        result.dropped.push({ ...entry, reason: 'Tenía más de 7 días sin enviarse.' })
        continue
      }
      try {
        await send(entry.body)
        removeEntry(entry.sessionId, userId, store)
        result.sent.push(entry)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        if (classifyError(err) === 'keep') {
          writeQueue(upsertEntry(readQueue(store), { ...entry, tries: entry.tries + 1, lastError: msg }), store)
          result.kept++
          // Sin red: no tiene sentido seguir intentando las demás ahora.
          if ((err as { name?: string })?.name === 'NetworkError') {
            result.kept += mine.length - mine.indexOf(entry) - 1
            break
          }
        } else {
          removeEntry(entry.sessionId, userId, store)
          result.dropped.push({ ...entry, reason: msg })
        }
      }
    }
    return result
  })()
  return flushing.finally(() => { flushing = null })
}
