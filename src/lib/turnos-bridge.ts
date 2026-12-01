/**
 * Puente con turnos cuando Horarios se abre dentro de su iframe.
 *
 * El token de la sesión de turnos NO viaja en la URL (quedaría en el historial
 * y en registros): Horarios lo pide a la ventana padre con postMessage y turnos
 * solo lo entrega al origen de Horarios. El servidor lo verifica y abre la
 * sesión del usuario REAL de turnos con su rol.
 */

/**
 * El token se acepta venga del origen que venga mientras llegue de la ventana
 * PADRE: el servidor lo verifica (firma de turnos) antes de abrir la sesión, así
 * que un sitio ajeno solo podría entrar con su propia sesión válida de turnos.
 * Antes se exigía un dominio fijo de turnos y, con otro dominio (o una versión
 * vieja de turnos en caché), Horarios quedaba en "No se recibió la sesión".
 */

/** Pide el token de turnos a la ventana padre (null si no responde a tiempo). */
export function requestTurnosToken(timeoutMs = 8000): Promise<string | null> {
  if (typeof window === 'undefined' || window.parent === window) return Promise.resolve(null)
  return new Promise((resolve) => {
    let done = false
    const finish = (v: string | null) => {
      if (done) return
      done = true
      window.removeEventListener('message', onMessage)
      clearTimeout(timer)
      clearInterval(retry)
      resolve(v)
    }
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent) return
      const d = e.data as { type?: string; token?: unknown } | null
      if (d?.type === 'horarios:token') finish(typeof d.token === 'string' && d.token ? d.token : null)
    }
    window.addEventListener('message', onMessage)
    // El padre puede no estar escuchando todavía: se repite la petición.
    const ask = () => { try { window.parent.postMessage({ type: 'horarios:need-token' }, '*') } catch { /* noop */ } }
    ask()
    const retry = setInterval(ask, 1000)
    const timer = setTimeout(() => finish(null), timeoutMs)
  })
}
