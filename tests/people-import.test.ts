// Pruebas de la lógica pura del frontend: `npm test` (node --test con tipos borrados).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectSeparator, headerToField, normalizeDate, parsePeopleText, splitRows, templateCsv } from '../src/lib/people-import.ts'

test('pegado desde Excel (tabulaciones) con encabezados en español y tildes', () => {
  const txt = 'Nombre completo\tTipo de documento\tNúmero de documento\tCelular acudiente\tAcudiente\tColumna rara\n' +
    'Ana Ruiz\tTarjeta de identidad\t1020304050\t300 444 5566\tMarta Ruiz\tx\n\n' +
    'Juan Gómez\tCC\t1020304001\t\t\t\n'
  const r = parsePeopleText(txt)
  assert.equal(r.separador, '\t')
  assert.equal(r.conEncabezados, true)
  assert.equal(r.personas.length, 2)
  assert.deepEqual(r.personas[0], { fila: 2, nombreCompleto: 'Ana Ruiz', tipoDocumento: 'Tarjeta de identidad', numeroDocumento: '1020304050', acudiente: { nombre: 'Marta Ruiz', telefono: '300 444 5566' } })
  assert.equal(r.personas[1].fila, 3, 'la fila vacía no cuenta como persona pero el número sigue al Excel')
  assert.ok(r.avisos.some((a) => a.includes('Columna rara')))
})

test('CSV con punto y coma y comillas', () => {
  const txt = '﻿Nombre;Documento;Correo\r\n"Ruiz; Ana";10203040;ana@x.co\r\n"Pérez ""Pepe""";555666;\r\n'
  const r = parsePeopleText(txt)
  assert.equal(r.separador, ';')
  assert.equal(r.personas[0].nombreCompleto, 'Ruiz; Ana')
  assert.equal(r.personas[1].nombreCompleto, 'Pérez "Pepe"')
  assert.equal(r.personas[1].correo, undefined)
})

test('sin encabezados: orden de la plantilla y aviso', () => {
  const r = parsePeopleText('Ana Ruiz,TI,1020304050\nJuan,CC,555666')
  assert.equal(r.conEncabezados, false)
  assert.equal(r.personas[0].fila, 1)
  assert.equal(r.personas[0].numeroDocumento, '1020304050')
  assert.ok(r.avisos.length > 0)
})

test('alias de encabezados y separadores', () => {
  assert.equal(headerToField('E-mail'), 'correo')
  assert.equal(headerToField('Teléfono del acudiente:'), 'acudienteTelefono')
  assert.equal(headerToField('CÉDULA'), 'numeroDocumento')
  assert.equal(headerToField('Observaciones'), null)
  assert.equal(detectSeparator('a,b;c;d'), ';')
  assert.equal(detectSeparator('a,b,c'), ',')
  assert.deepEqual(splitRows('a,"b\nc",d\n', ','), [['a', 'b\nc', 'd']])
})

test('fechas de Excel en formato colombiano', () => {
  assert.equal(normalizeDate('3/04/2011'), '2011-04-03')
  assert.equal(normalizeDate('2011-04-03'), '2011-04-03')
  assert.equal(normalizeDate('2011/4/3'), '2011-04-03')
  assert.equal(normalizeDate('ayer'), 'ayer', 'lo que no entiende se manda igual y el servidor lo valida')
})

test('la plantilla se vuelve a leer igual', () => {
  const r = parsePeopleText(templateCsv())
  assert.equal(r.conEncabezados, true)
  assert.equal(r.avisos.length, 0)
  assert.equal(r.personas[0].acudiente?.parentesco, 'madre')
})
