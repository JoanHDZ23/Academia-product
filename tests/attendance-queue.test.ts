import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyError, count, enqueue, flush, isExpired, pendingSessions, readQueue, upsertEntry, type QueueEntry } from '../src/lib/attendance-queue.ts'

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } }
const entry = (sessionId: string, userId = 'u1', clientSavedAt = new Date().toISOString()): QueueEntry => ({
  sessionId, userId, companyId: 'c1', clientSavedAt, tries: 0,
  body: { sessionId, clientSavedAt, confirmaciones: [{ estudianteUserId: 'e1', estado: 'presente' }] },
})
const netErr = () => Object.assign(new Error('Sin conexión'), { name: 'NetworkError' })
const apiErr = (status: number) => Object.assign(new Error('Rechazado'), { name: 'ApiError', status })

test('una entrada por sesión y usuario: el último guardado reemplaza al anterior', () => {
  let list = upsertEntry([], entry('s1'))
  list = upsertEntry(list, { ...entry('s1'), label: 'nuevo' })
  list = upsertEntry(list, entry('s1', 'u2'))
  assert.equal(list.length, 2)
  assert.equal(list.find((e) => e.userId === 'u1')?.label, 'nuevo')
})

test('clasificación de errores: sin red y 401 se conservan; 4xx se descarta', () => {
  assert.equal(classifyError(netErr()), 'keep')
  assert.equal(classifyError(apiErr(401)), 'keep')
  assert.equal(classifyError(apiErr(503)), 'keep')
  assert.equal(classifyError(apiErr(403)), 'drop')
  assert.equal(classifyError(apiErr(400)), 'drop')
})

test('vencimiento a los 7 días', () => {
  const now = Date.parse('2026-12-10T00:00:00Z')
  assert.equal(isExpired({ clientSavedAt: '2026-12-09T00:00:00Z' }, now), false)
  assert.equal(isExpired({ clientSavedAt: '2026-12-02T00:00:00Z' }, now), true)
})

test('flush envía solo las del usuario actual, una vez, y conserva si no hay red', async () => {
  const store = mem()
  enqueue(entry('s1'), store); enqueue(entry('s2'), store); enqueue(entry('s3', 'otro'), store)
  assert.deepEqual([...pendingSessions('u1', store)].sort(), ['s1', 's2'])
  const enviados: string[] = []
  let r = await flush('u1', async () => { throw netErr() }, store)
  assert.equal(r.sent.length, 0)
  assert.equal(r.kept, 2)
  assert.equal(count('u1', store), 2)
  assert.equal(readQueue(store).find((e) => e.sessionId === 's1')?.tries, 1)
  r = await flush('u1', async (b) => { enviados.push(b.sessionId) }, store)
  assert.deepEqual(enviados.sort(), ['s1', 's2'])
  assert.equal(count('u1', store), 0)
  assert.equal(count('otro', store), 1, 'la del otro usuario no se toca')
})

test('flush descarta lo rechazado por el servidor y lo vencido', async () => {
  const store = mem()
  enqueue(entry('viejo', 'u1', '2026-01-01T00:00:00Z'), store)
  enqueue(entry('s1'), store)
  const r = await flush('u1', async () => { throw apiErr(403) }, store)
  assert.equal(r.dropped.length, 2)
  assert.equal(count('u1', store), 0)
})
