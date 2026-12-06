/** Utilidades puras de Seguimiento y de "Mi asistencia" / "Mis excusas" (A4). Sin imports. */

export type SemaforoKey = 'ok' | 'riesgo' | 'excedido' | 'sin_datos'

/** Texto del semáforo (el color nunca va solo). */
export const SEMAFORO_TEXTO: Record<SemaforoKey, string> = {
  ok: 'Al día',
  riesgo: 'En riesgo',
  excedido: 'Superó el límite',
  sin_datos: 'Sin datos',
}

export const TIPO_EXCUSA: Record<string, string> = {
  medica: 'Médica',
  institucional: 'Institucional',
  personal: 'Personal',
  otra: 'Otra',
}

export const MAX_MOTIVO = 2000

export function fmtPct(n: number | null | undefined): string {
  return typeof n === 'number' && Number.isFinite(n) ? `${Math.round(n)}%` : '—'
}

/** Suma (o resta) días a una fecha AAAA-MM-DD sin depender de la zona horaria. */
export function sumarDias(iso: string, dias: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + dias))
  return t.toISOString().slice(0, 10)
}

/** Rango de los últimos `dias` días terminando hoy (incluido). */
export function rangoUltimosDias(hoyISO: string, dias = 30): { from: string; to: string } {
  return { from: sumarDias(hoyISO, -(dias - 1)), to: hoyISO }
}

/** Fechas para los chips del formulario de excusa: hoy y los `n - 1` días anteriores. */
export function fechasRecientes(hoyISO: string, n = 7): string[] {
  return Array.from({ length: n }, (_, i) => sumarDias(hoyISO, -i))
}

export type ExcusaDraft = { tipo: string; motivo: string; fechas: string[]; documentoUrl: string }

/** Valida la excusa antes de enviarla. Devuelve el mensaje de error o null. */
export function validarExcusa(d: ExcusaDraft, requiereExcusaFormal: boolean): string | null {
  if (!TIPO_EXCUSA[d.tipo]) return 'Elige el tipo de excusa.'
  if (d.fechas.length === 0) return 'Elige al menos una fecha.'
  const motivo = d.motivo.trim()
  if (motivo.length < 5) return 'Cuenta brevemente el motivo.'
  if (motivo.length > MAX_MOTIVO) return `El motivo no puede pasar de ${MAX_MOTIVO} caracteres.`
  const url = d.documentoUrl.trim()
  if (url && !/^https?:\/\//i.test(url)) return 'El soporte debe ser un enlace que empiece por http:// o https://.'
  if (d.tipo === 'medica' && requiereExcusaFormal && !url) return 'Para excusas médicas tu institución pide el enlace del soporte (por ejemplo, la incapacidad en Drive).'
  return null
}

/** Fecha local AAAA-MM-DD (no UTC). */
export function isoLocal(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
