/**
 * Contexto de incrustación (embed): cuando Academia se abre dentro de un iframe
 * del producto de turnos, recibe el contexto de la sesión por querystring
 * (companyId, user, role, companyName) y NO muestra pantalla de login.
 *
 * Lee los parámetros en el primer load y los persiste en sessionStorage para
 * que sobrevivan a los cambios de ruta dentro de la app.
 */

let _companyId = ''
let _user = ''
let _role = ''
let _companyName = ''
let _embed = false
let _initialized = false

/** true si la página está dentro de un iframe (p. ej. el de turnos). */
function inFrame(): boolean {
  try { return window.self !== window.top } catch { return true } // acceso bloqueado = está en un iframe de otro origen
}

/** El iframe lo abrió Klock (por si la marca no llegó en la URL). */
function openedByKlock(): boolean {
  try {
    const ref = document.referrer ? new URL(document.referrer).origin : ''
    return /^https:\/\/asignacion-register(-[a-z0-9-]+)?\.vercel\.app$/.test(ref)
  } catch { return false }
}

function init() {
  if (_initialized) return
  _initialized = true

  // Abierto directo (pestaña normal), aunque el enlace traiga `embed=1` o
  // datos viejos de turnos: es el ingreso normal con documento y PIN. Antes
  // eso dejaba la pantalla en "No se recibió la sesión de turnos".
  if (!inFrame()) {
    try {
      for (const k of ['companyId', 'user', 'role', 'companyName', '']) sessionStorage.removeItem(`ommex_academia_embed${k ? `_${k}` : ''}`)
    } catch { /* sin storage */ }
    _embed = false
    return
  }

  const params = new URLSearchParams(window.location.search)
  _companyId = params.get('companyId') ?? ''
  _user = params.get('user') ?? ''
  _role = params.get('role') ?? ''
  _companyName = params.get('companyName') ?? ''
  _embed = params.get('embed') === '1' || Boolean(_companyId)

  // Klock abre Horarios con `?embed=1` (sin companyId). Antes esa marca NO se
  // guardaba: al recargar o cambiar de ruta dentro del iframe se perdía y
  // aparecía la pantalla de documento y PIN dentro de Klock.
  if (_embed) { try { sessionStorage.setItem('ommex_academia_embed', '1') } catch { /* sin storage */ } }

  if (_companyId) {
    sessionStorage.setItem('ommex_academia_embed_companyId', _companyId)
    sessionStorage.setItem('ommex_academia_embed_user', _user)
    sessionStorage.setItem('ommex_academia_embed_role', _role)
    sessionStorage.setItem('ommex_academia_embed_companyName', _companyName)
    sessionStorage.setItem('ommex_academia_embed', '1')
  } else {
    _companyId = sessionStorage.getItem('ommex_academia_embed_companyId') ?? ''
    _user = sessionStorage.getItem('ommex_academia_embed_user') ?? ''
    _role = sessionStorage.getItem('ommex_academia_embed_role') ?? ''
    _companyName = sessionStorage.getItem('ommex_academia_embed_companyName') ?? ''
    _embed = _embed || sessionStorage.getItem('ommex_academia_embed') === '1' || openedByKlock()
  }
}

export function isEmbedded(): boolean {
  init()
  return _embed
}
export function getEmbedCompanyId(): string {
  init()
  return _companyId
}
export function getEmbedUser(): string {
  init()
  return _user
}
export function getEmbedRole(): string {
  init()
  return _role
}
export function getEmbedCompanyName(): string {
  init()
  return _companyName
}
