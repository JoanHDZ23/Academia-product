import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractQrToken, mensajeIngresoQr, qrLink } from '../src/lib/qr-token.ts'

const TOKEN = 'eyJzZXNzaW9uSWQiOiJzMSJ9.abcDEF123_-xyz'

test('extractQrToken acepta el token solo', () => {
  assert.equal(extractQrToken(`  ${TOKEN} `), TOKEN)
})

test('extractQrToken acepta el enlace del QR', () => {
  assert.equal(extractQrToken(qrLink('https://app.ejemplo.co/', TOKEN)), TOKEN)
  assert.equal(extractQrToken(`https://x.co/dashboard/marcar?a=1&qr=${TOKEN}#h`), TOKEN)
})

test('extractQrToken rechaza textos que no son QR de asistencia', () => {
  assert.equal(extractQrToken(''), null)
  assert.equal(extractQrToken('hola mundo'), null)
  assert.equal(extractQrToken('https://x.co/?qr=corto'), null)
  assert.equal(extractQrToken('a.b'), null)
})

test('mensajeIngresoQr traduce códigos y usa el texto del servidor si no conoce el código', () => {
  assert.match(mensajeIngresoQr('QR_INVALIDO', 'x'), /venció/)
  assert.equal(mensajeIngresoQr('OTRO', 'texto del servidor'), 'texto del servidor')
})
