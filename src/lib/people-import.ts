/**
 * A3 — Convierte texto pegado desde Excel/Google Sheets (TSV) o un CSV en filas.
 * SOLO transforma texto en filas: TODA la validación ocurre en el backend
 * (POST /academic/people/bulk), que es la única fuente de verdad.
 * Sin imports a propósito: se prueba con `node --test` (tests/people-import.test.ts).
 */

export type ImportField =
  | 'nombreCompleto' | 'tipoDocumento' | 'numeroDocumento' | 'correo' | 'telefono' | 'codigo' | 'fechaNacimiento'
  | 'acudienteNombre' | 'acudienteParentesco' | 'acudienteTelefono' | 'acudienteCorreo'

export type ParsedPerson = {
  fila: number
  nombreCompleto?: string
  tipoDocumento?: string
  numeroDocumento?: string
  correo?: string
  telefono?: string
  codigo?: string
  fechaNacimiento?: string
  acudiente?: { nombre?: string; parentesco?: string; telefono?: string; correo?: string }
}

export type ParseResult = {
  personas: ParsedPerson[]
  /** Avisos para mostrar (columnas ignoradas, sin encabezados…). */
  avisos: string[]
  separador: '\t' | ';' | ','
  conEncabezados: boolean
}

// TEXTO: encabezados de la plantilla (en este orden).
export const TEMPLATE_HEADERS: Array<{ field: ImportField; label: string }> = [
  { field: 'nombreCompleto', label: 'Nombre completo' },
  { field: 'tipoDocumento', label: 'Tipo documento' },
  { field: 'numeroDocumento', label: 'Documento' },
  { field: 'correo', label: 'Correo' },
  { field: 'telefono', label: 'Teléfono' },
  { field: 'codigo', label: 'Código' },
  { field: 'fechaNacimiento', label: 'Fecha nacimiento' },
  { field: 'acudienteNombre', label: 'Acudiente' },
  { field: 'acudienteParentesco', label: 'Parentesco' },
  { field: 'acudienteTelefono', label: 'Teléfono acudiente' },
  { field: 'acudienteCorreo', label: 'Correo acudiente' },
]

const ALIASES: Record<ImportField, string[]> = {
  nombreCompleto: ['nombre', 'nombre completo', 'nombres', 'nombres y apellidos', 'estudiante', 'alumno', 'nombre del estudiante', 'nombre estudiante'],
  tipoDocumento: ['tipo', 'tipo documento', 'tipo de documento', 'tipo doc', 'tipo id'],
  numeroDocumento: ['documento', 'numero documento', 'numero de documento', 'no documento', 'n documento', 'nro documento', 'cedula', 'identificacion', 'numero de identificacion'],
  correo: ['correo', 'email', 'e-mail', 'correo electronico', 'correo estudiante'],
  telefono: ['telefono', 'celular', 'movil', 'telefono estudiante', 'celular estudiante'],
  codigo: ['codigo', 'codigo estudiante', 'codigo del estudiante'],
  fechaNacimiento: ['fecha nacimiento', 'fecha de nacimiento', 'nacimiento', 'f nacimiento'],
  acudienteNombre: ['acudiente', 'nombre acudiente', 'nombre del acudiente', 'padre o madre', 'responsable'],
  acudienteParentesco: ['parentesco', 'parentesco acudiente'],
  acudienteTelefono: ['telefono acudiente', 'celular acudiente', 'telefono del acudiente', 'celular del acudiente', 'whatsapp acudiente', 'whatsapp'],
  acudienteCorreo: ['correo acudiente', 'email acudiente', 'correo del acudiente'],
}

/** "Teléfono del Acudiente:" → "telefono del acudiente" */
export function normalizeHeader(h: string): string {
  return h.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[._:*#()/\\-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

const ALIAS_INDEX = new Map<string, ImportField>()
for (const [field, list] of Object.entries(ALIASES) as Array<[ImportField, string[]]>) {
  for (const a of list) ALIAS_INDEX.set(normalizeHeader(a), field)
}
export function headerToField(h: string): ImportField | null {
  return ALIAS_INDEX.get(normalizeHeader(h)) ?? null
}

/** Separador por la primera línea: tabulación (Excel) > punto y coma (Excel en español) > coma. */
export function detectSeparator(firstLine: string): '\t' | ';' | ',' {
  if (firstLine.includes('\t')) return '\t'
  const semis = (firstLine.match(/;/g) ?? []).length
  const commas = (firstLine.match(/,/g) ?? []).length
  return semis >= commas && semis > 0 ? ';' : ','
}

/** Divide el texto en celdas respetando comillas ("a; b", "" escapado y saltos dentro de comillas). */
export function splitRows(text: string, sep: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const src = text.replace(/^﻿/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += ch
      continue
    }
    if (ch === '"' && cell.trim() === '') { quoted = true; cell = ''; continue }
    if (ch === sep) { row.push(cell); cell = ''; continue }
    if (ch === '\r') continue
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue }
    cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''))
}

/** Fechas de Excel en formato colombiano (día primero) a AAAA-MM-DD. Lo demás se deja igual. */
export function normalizeDate(s: string): string {
  const v = s.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  const iso = v.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/)
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`
  return v
}

/**
 * Texto → personas. La primera fila son los encabezados si alguno se reconoce;
 * si no, se usa el orden de la plantilla (con un aviso). `fila` es el número de
 * fila del Excel (encabezado = 1) para que los errores del servidor se entiendan.
 */
export function parsePeopleText(text: string): ParseResult {
  const firstLine = text.replace(/^﻿/, '').split(/\r?\n/).find((l) => l.trim() !== '') ?? ''
  const separador = detectSeparator(firstLine)
  const rows = splitRows(text, separador)
  const avisos: string[] = []
  if (!rows.length) return { personas: [], avisos, separador, conEncabezados: false }

  const header = rows[0]
  const mapped = header.map((h) => headerToField(h))
  const conEncabezados = mapped.some((f) => f !== null)
  let columnas: Array<ImportField | null>
  let datos: string[][]
  let primeraFila: number
  if (conEncabezados) {
    columnas = mapped
    datos = rows.slice(1)
    primeraFila = 2
    const vistos = new Set<ImportField>()
    header.forEach((h, i) => {
      const f = mapped[i]
      if (!f) { if (h) avisos.push(`Se ignorará la columna "${h}".`); return }
      if (vistos.has(f)) { avisos.push(`La columna "${h}" está repetida: se usa la primera.`); columnas[i] = null }
      vistos.add(f)
    })
    if (!vistos.has('nombreCompleto')) avisos.push('Falta la columna del nombre.')
    if (!vistos.has('numeroDocumento')) avisos.push('Falta la columna del documento.')
  } else {
    columnas = TEMPLATE_HEADERS.map((t) => t.field)
    datos = rows
    primeraFila = 1
    avisos.push('No se reconocieron encabezados: se usa el orden de la plantilla (Nombre, Tipo, Documento, Correo, …).')
  }

  const personas = datos.map((cells, idx): ParsedPerson => {
    const get = (f: ImportField) => {
      const i = columnas.indexOf(f)
      return i >= 0 ? (cells[i] ?? '').trim() : ''
    }
    const p: ParsedPerson = { fila: primeraFila + idx }
    const put = (k: keyof Omit<ParsedPerson, 'fila' | 'acudiente'>, v: string) => { if (v) p[k] = v }
    put('nombreCompleto', get('nombreCompleto'))
    put('tipoDocumento', get('tipoDocumento'))
    put('numeroDocumento', get('numeroDocumento'))
    put('correo', get('correo'))
    put('telefono', get('telefono'))
    put('codigo', get('codigo'))
    const fn = get('fechaNacimiento')
    if (fn) p.fechaNacimiento = normalizeDate(fn)
    const acu = { nombre: get('acudienteNombre'), parentesco: get('acudienteParentesco'), telefono: get('acudienteTelefono'), correo: get('acudienteCorreo') }
    if (acu.nombre || acu.telefono || acu.correo) {
      p.acudiente = Object.fromEntries(Object.entries(acu).filter(([, v]) => v)) as ParsedPerson['acudiente']
    }
    return p
  })
  return { personas, avisos, separador, conEncabezados }
}

/** CSV de plantilla (separador ";" para que Excel en español lo abra en columnas). */
export function templateCsv(): string {
  const head = TEMPLATE_HEADERS.map((h) => h.label).join(';')
  const ejemplo = ['Ana María Ruiz', 'TI', '1020304050', '', '3001112233', 'A-12', '2011-04-03', 'Marta Ruiz', 'madre', '3004445566', ''].join(';')
  return `﻿${head}\r\n${ejemplo}\r\n`
}
