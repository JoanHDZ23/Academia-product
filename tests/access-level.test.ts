import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAccessLevel, shouldBlockWrite } from '../src/lib/access-level.ts'

test('solo lectura bloquea escrituras, no lecturas ni /auth/', () => {
  assert.equal(shouldBlockWrite('view', 'POST', '/groups'), true)
  assert.equal(shouldBlockWrite('view', 'delete', '/groups/1'), true)
  assert.equal(shouldBlockWrite('view', 'GET', '/groups'), false)
  assert.equal(shouldBlockWrite('view', 'POST', '/auth/embed'), false)
})

test('sin nivel o con edición no bloquea (comportamiento de hoy)', () => {
  assert.equal(shouldBlockWrite(null, 'POST', '/groups'), false)
  assert.equal(shouldBlockWrite('edit', 'PATCH', '/groups'), false)
  assert.equal(shouldBlockWrite('full', 'PUT', '/groups'), false)
})

test('parseAccessLevel', () => {
  assert.equal(parseAccessLevel('view'), 'view')
  assert.equal(parseAccessLevel('x'), null)
})
