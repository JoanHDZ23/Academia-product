import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { ReadOnlyBanner } from '../components/ReadOnlyBanner'

/**
 * Dentro de turnos: sin encabezado propio (lo pone turnos), con el mismo fondo
 * claro y ancho de contenido que el resto de Horarios.
 */
export function EmbedLayout() {
  // Sesión de Horarios vencida dentro de Klock: se vuelve a abrir con la sesión
  // de Klock (recargar repite el ingreso automático), nunca con documento y PIN.
  useEffect(() => {
    const onExpired = () => {
      // Como mucho una vez cada 30 s (evita un ciclo si el servidor sigue rechazando).
      const last = Number(sessionStorage.getItem('ommex_academia_embed_reload') ?? 0)
      if (Date.now() - last < 30_000) return
      sessionStorage.setItem('ommex_academia_embed_reload', String(Date.now()))
      window.location.reload()
    }
    window.addEventListener('ommex:session-expired', onExpired)
    return () => window.removeEventListener('ommex:session-expired', onExpired)
  }, [])
  return (
    <div className="hz-app">
      <ReadOnlyBanner />
      <main className="hz-main" style={{ paddingBottom: '1.5rem' }}>
        <Outlet />
      </main>
    </div>
  )
}
