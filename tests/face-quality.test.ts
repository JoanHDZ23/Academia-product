import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assessFace, averageDescriptors } from '../src/lib/face-quality.ts'

const frame = (box: { x: number; y: number; width: number; height: number } | null, extra: Partial<Parameters<typeof assessFace>[0]> = {}) =>
  assessFace({ boxes: box ? [box] : [], videoWidth: 640, videoHeight: 640, brightness: 120, ...extra })
const centered = { x: 200, y: 180, width: 240, height: 280 }

test('rostro bien puesto: se puede capturar', () => {
  assert.equal(frame(centered).ok, true)
})
test('indicaciones claras para cada problema', () => {
  assert.equal(frame(null).hint, 'Centra tu rostro en el círculo')
  assert.equal(frame({ x: 290, y: 290, width: 80, height: 90 }).hint, 'Acércate un poco más')
  assert.equal(frame({ x: 0, y: 0, width: 600, height: 620 }).hint, 'Aléjate un poco')
  assert.equal(frame({ x: 10, y: 180, width: 240, height: 280 }).hint, 'Centra tu rostro en el círculo')
  assert.equal(frame(centered, { brightness: 30 }).hint, 'Busca un lugar con más luz')
  assert.equal(frame(centered, { brightness: 245 }).hint, 'Hay demasiada luz detrás o sobre ti')
  assert.equal(frame(centered, { previous: { ...centered, x: 120 } }).hint, 'Quédate quieto un momento')
  assert.equal(frame(centered, { boxes: [centered, { x: 0, y: 0, width: 200, height: 230 }] }).hint, 'Solo debe aparecer una persona')
  assert.equal(frame(centered, { boxes: [centered, { x: 0, y: 0, width: 40, height: 40 }] }).ok, true, 'una cara pequeña al fondo no bloquea')
  assert.equal(frame(centered, { brightness: null }).ok, true, 'sin medir brillo no se bloquea')
})
test('promedio de descriptores', () => {
  const a = new Array(128).fill(0.2), b = new Array(128).fill(0.4)
  const avg = averageDescriptors([a, b, [1, 2]])!
  assert.ok(Math.abs(avg[5] - 0.3) < 1e-6)
  assert.equal(averageDescriptors([]), null)
})
