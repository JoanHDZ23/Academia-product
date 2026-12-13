/**
 * Nivel de acceso del usuario a Horarios según lo que decide el administrador
 * de su empresa en Klock. 'view' = solo lectura: se puede consultar, pero las
 * escrituras se bloquean en el cliente (el servidor responde 403 READ_ONLY).
 * Sin dato (servidor anterior) se trata como edición, igual que hoy.
 */
export type AccessLevel = 'view' | 'edit' | 'full'

export const READ_ONLY_MESSAGE = 'Tienes acceso de solo lectura en Horarios.'
export const MODULE_DENIED_MESSAGE = 'No tienes acceso a Horarios. Pide acceso al administrador de tu empresa.'
export const ACCESS_CHANGED_EVENT = 'horarios:access-changed'

const KEY = 'ommex_academia_access_level'
const WRITE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE'])

export function parseAccessLevel(value: unknown): AccessLevel | null {
  return value === 'view' || value === 'edit' || value === 'full' ? value : null
}

/** ¿Hay que bloquear esta petición por ser de solo lectura? Las rutas /auth/ no se bloquean. */
export function shouldBlockWrite(level: AccessLevel | null, method: string, path: string): boolean {
  return level === 'view' && WRITE_METHODS.has(method.toUpperCase()) && !path.startsWith('/auth/')
}

export function getAccessLevel(): AccessLevel | null {
  try { return parseAccessLevel(window.localStorage.getItem(KEY)) } catch { return null }
}

export function setAccessLevel(level: AccessLevel | null): void {
  const prev = getAccessLevel()
  try {
    if (level) window.localStorage.setItem(KEY, level)
    else window.localStorage.removeItem(KEY)
  } catch { /* sin almacenamiento */ }
  if (prev !== level && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ACCESS_CHANGED_EVENT))
}
