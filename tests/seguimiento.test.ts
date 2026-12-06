import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fechasRecientes, fmtPct, rangoUltimosDias, sumarDias, validarExcusa } from '../src/lib/seguimiento.ts'

test('sumarDias cruza meses y años', () => {
  assert.equal(sumarDias('2026-03-01', -1), '2026-02-28')
  assert.equal(sumarDias('2026-12-31', 1), '2027-01-01')
})

test('rangoUltimosDias incluye hoy', () => {
  assert.deepEqual(rangoUltimosDias('2026-12-06', 30), { from: '2026-11-07', to: '2026-12-06' })
})

test('fechasRecientes empieza por hoy', () => {
  assert.deepEqual(fechasRecientes('2026-12-06', 3), ['2026-12-06', '2026-12-05', '2026-12-04'])
})

test('fmtPct muestra guion sin datos', () => {
  assert.equal(fmtPct(null), '—')
  assert.equal(fmtPct(87.6), '88%')
})

test('validarExcusa', () => {
  const base = { tipo: 'personal', motivo: 'Cita familiar', fechas: ['2026-12-05'], documentoUrl: '' }
  assert.equal(validarExcusa(base, true), null)
  assert.match(validarExcusa({ ...base, fechas: [] }, false)!, /fecha/)
  assert.match(validarExcusa({ ...base, motivo: 'x' }, false)!, /motivo/)
  assert.match(validarExcusa({ ...base, tipo: 'medica' }, true)!, /soporte/)
  assert.equal(validarExcusa({ ...base, tipo: 'medica' }, false), null)
  assert.match(validarExcusa({ ...base, documentoUrl: 'drive/abc' }, false)!, /http/)
  assert.match(validarExcusa({ ...base, motivo: 'a'.repeat(2001) }, false)!, /2000/)
})
