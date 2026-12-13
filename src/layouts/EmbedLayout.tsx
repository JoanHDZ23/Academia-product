import { Outlet } from 'react-router-dom'
import { ReadOnlyBanner } from '../components/ReadOnlyBanner'

/**
 * Dentro de turnos: sin encabezado propio (lo pone turnos), con el mismo fondo
 * claro y ancho de contenido que el resto de Horarios.
 */
export function EmbedLayout() {
  return (
    <div className="hz-app">
      <ReadOnlyBanner />
      <main className="hz-main" style={{ paddingBottom: '1.5rem' }}>
        <Outlet />
      </main>
    </div>
  )
}
