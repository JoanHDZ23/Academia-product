import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allPresent, countMarks, initialMark, nextMark, toConfirmaciones } from '../src/lib/attendance-marks.ts'

test('estado inicial: sin registro = sin marcar; excusa aprobada = justificado', () => {
  assert.equal(initialMark(null), 'sin_marcar')
  assert.equal(initialMark({ estado: 'justificado' }), 'justificado')
  assert.equal(initialMark({ estado: 'presente', horaIngreso: 'x' }), 'presente')
  assert.equal(initialMark({ estado: 'excusa_pendiente' }), 'sin_marcar')
})

test('tocar la fila recorre presente → tardanza → ausente → presente', () => {
  assert.equal(nextMark('sin_marcar'), 'presente')
  assert.equal(nextMark('presente'), 'tardanza')
  assert.equal(nextMark('tardanza'), 'ausente')
  assert.equal(nextMark('ausente'), 'presente')
  assert.equal(nextMark('justificado'), 'justificado')
})

test('todos presentes respeta tardanza y justificado; el cuerpo no envía justificados', () => {
  const m = allPresent({ a: 'sin_marcar', b: 'ausente', c: 'tardanza', d: 'justificado' })
  assert.deepEqual(m, { a: 'presente', b: 'presente', c: 'tardanza', d: 'justificado' })
  assert.deepEqual(countMarks({ a: 'sin_marcar', b: 'presente' }).sin_marcar, 1)
  assert.deepEqual(toConfirmaciones({ a: 'sin_marcar', d: 'justificado', c: 'tardanza' }), [
    { estudianteUserId: 'a', estado: 'ausente' }, { estudianteUserId: 'c', estado: 'tardanza' },
  ])
})
