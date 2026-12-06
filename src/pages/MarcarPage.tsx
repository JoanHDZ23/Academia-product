import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { getCurrentUser } from '../lib/auth-storage'
import { extractQrToken, savePendingQr } from '../lib/qr-token'

/**
 * /dashboard/marcar?qr=<token> — destino del QR cuando el alumno lo lee con la
 * cámara del sistema. Guarda el token (sobrevive al inicio de sesión) y lleva al
 * inicio, donde StudentHome lo envía. Va fuera de RequireAuth para no perder el
 * token si hay que iniciar sesión primero.
 */
export default function MarcarPage() {
  const [params] = useSearchParams()
  const user = getCurrentUser()
  const qrToken = extractQrToken(params.get('qr') ?? '')

  if (user && user.role !== 'estudiante') {
    return (
      <div className="hz-center" data-testid="marcar-staff">
        <div className="ac-card" style={{ maxWidth: 420 }}>
          {/* TEXTO */}
          <h2 style={{ margin: 0 }}>Este enlace es para alumnos</h2>
          <p style={{ margin: 0 }}>El QR de asistencia lo escanean los alumnos con su cuenta. Tú puedes revisar quién marcó en Gestión académica → Clases.</p>
          <Link className="hz-link" to="/dashboard/academico?tab=clases">Ir a Clases</Link>
        </div>
      </div>
    )
  }

  if (qrToken) savePendingQr(qrToken)
  return <Navigate replace to={user ? '/dashboard' : '/login'} />
}
