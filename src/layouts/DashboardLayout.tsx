import { ReadOnlyBanner } from '../components/ReadOnlyBanner'
import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { CalendarClock, ClipboardList, Home, LogOut } from 'lucide-react'
import { clearApiCache, clearCurrentUser, getCurrentToken, getCurrentUser } from '../lib/auth-storage'
import { apiRequest, type CompanyResponse } from '../lib/api'

type NavItem = { to: string; label: string; end?: boolean; icon: typeof Home }

/**
 * Contenedor de Horarios por el enlace directo: encabezado blanco con la marca,
 * la institución y el usuario; contenido centrado sobre fondo claro (como
 * Trazabilidad). En móvil la navegación pasa a una barra inferior.
 */
export function DashboardLayout() {
  const navigate = useNavigate()
  const user = getCurrentUser()
  const token = getCurrentToken()
  const role = user?.role
  const isStaff = role === 'admin' || role === 'supervisor' || role === 'docente'
  const [companyName, setCompanyName] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)

  // Horarios usa siempre el tema claro (igual que Trazabilidad).
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'light')
    try { localStorage.setItem('klock-theme', 'light') } catch { /* sin storage */ }
  }, [])

  const items = useMemo<NavItem[]>(() => {
    const list: NavItem[] = [{ to: '/dashboard', label: 'Inicio', end: true, icon: Home }]
    if (isStaff) list.push({ to: '/dashboard/academico', label: 'Gestión', icon: ClipboardList })
    return list
  }, [isStaff])

  const logout = () => { clearCurrentUser(); clearApiCache(); navigate('/login', { replace: true }) }

  // 401 en cualquier llamada: la sesión venció.
  useEffect(() => {
    const onExpired = () => { clearCurrentUser(); navigate('/login', { replace: true }) }
    window.addEventListener('ommex:session-expired', onExpired)
    return () => window.removeEventListener('ommex:session-expired', onExpired)
  }, [navigate])

  useEffect(() => {
    if (!token) return
    void apiRequest<CompanyResponse>('/companies/me', { token })
      .then((c) => { setCompanyName(c.nombre); try { localStorage.setItem('academia:institution-name', c.nombre) } catch { /* sin almacenamiento */ } })
      .catch(() => setCompanyName(''))
  }, [token])

  // Cierra el menú del usuario al tocar fuera.
  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false) }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [menuOpen])

  const initials = useMemo(() => {
    const s = user?.nombreCompleto?.trim()
    if (!s) return 'H'
    return s.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('')
  }, [user?.nombreCompleto])

  const roleLabel = role === 'admin' ? 'Administrador' : role === 'supervisor' ? 'Coordinador' : role === 'docente' ? 'Docente' : role === 'estudiante' ? 'Alumno' : 'Usuario'

  const nav = (cls: string) => items.map((it) => (
    <NavLink key={it.to} to={it.to} end={it.end}
      className={({ isActive }) => `hz-nav__link${isActive ? ' hz-nav__link--active' : ''}${cls}`}>
      <it.icon size={18} />
      <span>{it.label}</span>
    </NavLink>
  ))

  return (
    <div className="hz-app">
      <ReadOnlyBanner />
      <header className="hz-header">
        <div className="hz-header__inner">
          <NavLink to="/dashboard" className="hz-brand" aria-label="Horarios — inicio">
            <span className="hz-brand__icon"><CalendarClock size={20} /></span>
            <span className="hz-brand__text">
              <span className="hz-brand__title">Horarios</span>
              <span className="hz-brand__sub">{companyName || 'Clases y asistencia'}</span>
            </span>
          </NavLink>
          <nav className="hz-nav" aria-label="Secciones">{nav('')}</nav>
          <div className="hz-user" ref={menuRef}>
            <button type="button" className="hz-avatar" onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu" aria-expanded={menuOpen} aria-label="Mi cuenta">{initials}</button>
            {menuOpen && (
              <div className="hz-menu" role="menu">
                <div className="hz-menu__name">{user?.nombreCompleto ?? 'Usuario'}</div>
                <div className="hz-menu__meta">{user?.cargo || roleLabel}{companyName ? ` · ${companyName}` : ''}</div>
                {user?.correo && !user.correo.endsWith('@klock.local') && <div className="hz-menu__meta">{user.correo}</div>}
                <div className="hz-menu__sep" />
                <button type="button" className="hz-menu__btn" role="menuitem" onClick={logout}>
                  <LogOut size={16} /> Cerrar sesión
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="hz-main">
        <Outlet />
      </main>

      {items.length > 1 && <nav className="hz-bottom-nav" aria-label="Secciones">{nav('')}</nav>}
    </div>
  )
}
