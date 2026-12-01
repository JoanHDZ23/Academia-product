import { Outlet, useLocation } from 'react-router-dom'

/** Pantallas de ingreso/registro: fondo claro y tarjeta centrada (estilo Trazabilidad). */
export function AuthLayout() {
  const { pathname } = useLocation()
  // Los formularios de registro necesitan más ancho que el ingreso.
  const wide = pathname !== '/login'
  return (
    <main className="hz-auth">
      <section className={`hz-card hz-auth__card${wide ? ' hz-auth__card--wide' : ''}`}>
        <Outlet />
      </section>
    </main>
  )
}
