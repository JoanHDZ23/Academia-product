import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Activity, ArrowRight, BookOpen, CalendarDays, ClipboardList, GraduationCap, Users } from 'lucide-react'
import { apiRequest, type DashboardSummaryResponse } from '../lib/api'
import { getCurrentToken, getCurrentUser } from '../lib/auth-storage'
import StudentHome from './StudentHome'

/** Inicio de Horarios (empleados). Los alumnos ven su propio inicio. */
export default function DashboardHomePage() {
  const navigate = useNavigate()
  const user = getCurrentUser()
  const token = getCurrentToken()
  const isEstudiante = user?.role === 'estudiante'
  const isDocente = user?.role === 'docente'
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null)

  useEffect(() => {
    if (!token || isEstudiante) return
    void apiRequest<DashboardSummaryResponse>('/academic/dashboard-summary', { token })
      .then(setSummary)
      .catch(() => setSummary(null))
  }, [token, isEstudiante])

  if (isEstudiante) return <StudentHome />

  const first = user?.nombreCompleto?.split(/\s+/)[0] ?? ''
  const stats = summary
    ? [
        { label: 'Clases hoy', value: summary.sesionesHoy, meta: 'Programadas', to: isDocente || user?.role === 'admin' ? '?tab=clases' : undefined },
        { label: '% Asistencia', value: summary.porcentajeAsistencia === null ? '—' : `${summary.porcentajeAsistencia}%`, meta: summary.porcentajeAsistencia === null ? 'Sin registros aún' : 'Últimas 2 semanas', to: '?tab=seguimiento&s=asistencia' },
        { label: 'Alumnos', value: summary.totalEstudiantes, meta: 'Activos', to: isDocente ? undefined : '?tab=personas' },
        { label: 'Alertas', value: summary.alertasPendientes, meta: 'Sin leer', to: '?tab=seguimiento&s=alertas' },
      ]
    : []

  const actions = isDocente
    ? [
        { title: 'Mis clases', desc: 'Pasa lista, muestra el QR y gestiona tus clases de hoy.', icon: ClipboardList, gradient: 'linear-gradient(135deg, #3b82f6, #0284c7)', to: '?tab=clases' },
        { title: 'Seguimiento', desc: 'Alertas, excusas y % de asistencia de tus alumnos.', icon: Activity, gradient: 'linear-gradient(135deg, #ef4444, #db2777)', to: '?tab=seguimiento' },
        { title: 'Mis salones', desc: 'Tus grupos e invitación de alumnos.', icon: Users, gradient: 'linear-gradient(135deg, #10b981, #0d9488)', to: '?tab=salones' },
      ]
    : [
        { title: 'Seguimiento', desc: 'Alertas, excusas, % de asistencia e ingresos por validar.', icon: Activity, gradient: 'linear-gradient(135deg, #ef4444, #db2777)', to: '?tab=seguimiento' },
        { title: 'Horarios de clase', desc: 'Franjas por día, docente y asignatura; genera las sesiones.', icon: CalendarDays, gradient: 'linear-gradient(135deg, #3b82f6, #0284c7)', to: '?tab=horarios' },
        { title: 'Grupos y salones', desc: 'Alumnos, docentes y horario de cada grupo.', icon: Users, gradient: 'linear-gradient(135deg, #10b981, #0d9488)', to: '?tab=grupos' },
        { title: 'Personas', desc: 'Alumnos (importa tu lista desde Excel) y docentes.', icon: GraduationCap, gradient: 'linear-gradient(135deg, #6366f1, #7c3aed)', to: '?tab=personas' },
        { title: 'Asignaturas y sedes', desc: 'Catálogo de materias y lugares de clase.', icon: BookOpen, gradient: 'linear-gradient(135deg, #f59e0b, #ea580c)', to: '?tab=asignaturas' },
      ]

  return (
    <div className="hz-stack">
      <section className="hz-hero">
        <h1>{first ? `Hola, ${first}` : 'Horarios'}</h1>
        <p>{isDocente ? 'Tus clases, asistencia y salones en un solo lugar.' : 'Resumen de clases, asistencia y población de tu institución.'}</p>
      </section>

      {stats.length > 0 && (
        <section className="hz-section">
          <div>
            <p className="hz-eyebrow">Hoy</p>
            <h2 className="hz-title">Resumen</h2>
          </div>
          <div className="hz-stats">
            {stats.map((s) => (
              s.to ? (
                <button key={s.label} type="button" className="hz-card hz-stat hz-stat--link" onClick={() => navigate(`/dashboard/academico${s.to}`)}>
                  <div className="hz-stat__value">{s.value}</div>
                  <div className="hz-stat__label">{s.label}</div>
                  <div className="hz-stat__meta">{s.meta}</div>
                </button>
              ) : (
                <article key={s.label} className="hz-card hz-stat">
                  <div className="hz-stat__value">{s.value}</div>
                  <div className="hz-stat__label">{s.label}</div>
                  <div className="hz-stat__meta">{s.meta}</div>
                </article>
              )
            ))}
          </div>
        </section>
      )}

      <section className="hz-section">
        <div>
          <p className="hz-eyebrow">Gestión</p>
          <h2 className="hz-title">¿Qué quieres hacer?</h2>
        </div>
        <div className="hz-grid-2">
          {actions.map((a) => (
            <div key={a.title} className="hz-card hz-card--interactive">
              <button type="button" className="hz-action" onClick={() => navigate(`/dashboard/academico${a.to}`)}>
                <span className="hz-action__icon" style={{ backgroundImage: a.gradient }}><a.icon size={24} /></span>
                <span className="hz-action__body">
                  <p className="hz-action__title">{a.title}</p>
                  <p className="hz-action__desc">{a.desc}</p>
                </span>
                <span className="hz-action__go"><ArrowRight size={18} /></span>
              </button>
            </div>
          ))}
        </div>
      </section>

      {user && (
        <section className="hz-section">
          <div>
            <p className="hz-eyebrow">Cuenta</p>
            <h2 className="hz-title">Mi información</h2>
          </div>
          <div className="hz-card hz-info">
            <div><div className="hz-info__label">Nombre</div><div className="hz-info__value">{user.nombreCompleto}</div></div>
            <div><div className="hz-info__label">Cargo</div><div className="hz-info__value">{user.cargo || '—'}</div></div>
            <div><div className="hz-info__label">Rol</div><div className="hz-info__value" style={{ textTransform: 'capitalize' }}>{user.role === 'supervisor' ? 'Coordinador' : user.role}</div></div>
            {user.correo && !user.correo.endsWith('@klock.local') && (
              <div><div className="hz-info__label">Correo</div><div className="hz-info__value">{user.correo}</div></div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
