/**
 * QR de asistencia (A2).
 * El QR del docente codifica `${origin}/dashboard/marcar?qr=<token>` para que la
 * cámara del sistema abra la app; el escáner de la app acepta el enlace o el
 * token solo (`payload.firma`, base64url).
 */

const TOKEN_RE = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/
const PENDING_KEY = 'academia:pending-qr'

/** Extrae el token de lo leído/pegado (enlace completo o token). null si no es un QR de asistencia. */
export function extractQrToken(raw: string): string | null {
  const text = String(raw ?? '').trim()
  if (!text) return null
  if (TOKEN_RE.test(text)) return text
  const m = text.match(/[?&]qr=([^&#\s]+)/)
  if (m) {
    let value = m[1]
    try { value = decodeURIComponent(value) } catch { /* se deja tal cual */ }
    return TOKEN_RE.test(value) ? value : null
  }
  return null
}

/** Enlace que se pone dentro del QR. */
export function qrLink(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}/dashboard/marcar?qr=${encodeURIComponent(token)}`
}

/** Guarda el QR leído con la cámara del sistema mientras el alumno inicia sesión. */
export function savePendingQr(token: string): void {
  try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ token, at: Date.now() })) } catch { /* sin almacenamiento */ }
}

/** Devuelve (y borra) el QR pendiente si tiene menos de 5 minutos. */
export function takePendingQr(now = Date.now()): string | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY)
    if (!raw) return null
    sessionStorage.removeItem(PENDING_KEY)
    const { token, at } = JSON.parse(raw) as { token?: string; at?: number }
    if (!token || typeof at !== 'number' || now - at > 5 * 60_000) return null
    return token
  } catch { return null }
}

/** Mensaje para el alumno según el `code` del backend (ingreso-qr). */
export function mensajeIngresoQr(code: string | undefined, fallback: string): string {
  switch (code) {
    case 'QR_INVALIDO': return 'El código venció o no es válido. Escanea el QR que está en pantalla ahora.'
    case 'QR_OTRO_DIA': return 'Este QR es de una clase de otro día.'
    case 'SESION_CERRADA': return 'La clase ya terminó o fue cancelada. Habla con tu docente.'
    case 'NO_ES_TU_GRUPO': return 'Este QR es de una clase de otro grupo.'
    case 'QR_OTRA_INSTITUCION': return 'Este QR es de otra institución.'
    case 'SOLO_ESTUDIANTES': return 'Este enlace es para alumnos. Inicia sesión con la cuenta del alumno.'
    case 'FACE_MISMATCH': return 'Tu rostro no coincide con el registrado. Pide al docente que te marque.'
    default: return fallback
  }
}
