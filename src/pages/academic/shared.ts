import type { DiaSemana } from '../../lib/api'

// Constantes y tipos compartidos por las pestañas de Gestión.

export const DIAS: { value: DiaSemana; label: string }[] = [
  { value: 'lunes', label: 'Lun' },
  { value: 'martes', label: 'Mar' },
  { value: 'miercoles', label: 'Mié' },
  { value: 'jueves', label: 'Jue' },
  { value: 'viernes', label: 'Vie' },
  { value: 'sabado', label: 'Sáb' },
  { value: 'domingo', label: 'Dom' },
]

export const TIPO_DOC_OPTS = [
  { label: 'Cédula de ciudadanía', value: 'CC' },
  { label: 'Tarjeta de identidad', value: 'TI' },
  { label: 'Cédula de extranjería', value: 'CE' },
  { label: 'Pasaporte', value: 'PA' },
]

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

export type Feedback = { kind: 'success' | 'error'; message: string } | null

export type Notify = (k: 'success' | 'error', m: string) => void

/** "2026-12-06" → "6 de diciembre de 2026" (mes en minúscula, como en es-CO) */
export function fmtFechaLarga(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} de ${MESES[m - 1].toLowerCase()} de ${y}`
}
