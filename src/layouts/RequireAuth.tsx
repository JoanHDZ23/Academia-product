import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { apiRequest, ApiError, type EmbedLoginResponse } from '../lib/api'
import { MODULE_DENIED_MESSAGE, parseAccessLevel, setAccessLevel } from '../lib/access-level'
import { clearCurrentUser, getCurrentToken, getCurrentUser, isOfflineSessionValid, setCurrentToken, setCurrentUser } from '../lib/auth-storage'
import { isEmbedded } from '../lib/embed-context'
import { requestTurnosToken } from '../lib/turnos-bridge'

function getTokenExpiry(token: string): number | null {
  try {
    const payloadBase64 = token.split('.')[1]
    if (!payloadBase64) return null
    const decoded = JSON.parse(atob(payloadBase64.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number }
    return decoded.exp ?? null
  } catch {
    return null
  }
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const user = getCurrentUser()
  const token = getCurrentToken()
  const embedded = isEmbedded()
  const now = useMemo(() => Date.now() / 1000, [])

  const [embedState, setEmbedState] = useState<'idle' | 'loading' | 'done' | 'error' | 'denied'>('idle')
  const [embedError, setEmbedError] = useState<string | null>(null)

  const hasSession = Boolean(user && token)

  // Dentro de turnos: SIEMPRE se abre la sesión del usuario de turnos actual
  // (puede haber cambiado de usuario o de rol desde la última vez).
  useEffect(() => {
    if (!embedded || embedState !== 'idle') return
    setEmbedState('loading')
    void (async () => {
      try {
        // Dentro de Klock nunca se pide documento ni PIN: se usa la sesión de
        // Klock. Si algo falla (Klock aún cargando, servidor despertando) se
        // reintenta solo antes de mostrar un error.
        let res: EmbedLoginResponse | null = null
        let lastErr: unknown = null
        for (let attempt = 0; attempt < 3 && !res; attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt))
          try {
            const turnosToken = await requestTurnosToken()
            if (!turnosToken) throw new Error('No se recibió la sesión de Klock. Recarga Klock (Ctrl + Shift + R) y vuelve a abrir Horarios.')
            res = await apiRequest<EmbedLoginResponse>('/auth/embed', { method: 'POST', body: { turnosToken } })
          } catch (e) {
            lastErr = e
            // Sin permiso o sesión de Klock vencida: reintentar no cambia nada.
            if (e instanceof ApiError && (e.code === 'MODULE_DENIED' || e.status === 401 || e.status === 403)) break
          }
        }
        if (!res) throw lastErr ?? new Error('No fue posible abrir Horarios.')
        clearCurrentUser()
        setAccessLevel(parseAccessLevel(res.accessLevel))
        setCurrentToken(res.token)
        setCurrentUser({
          id: res.user.id,
          companyId: res.user.companyId,
          nombreCompleto: res.user.nombreCompleto,
          correo: res.user.correo,
          cargo: res.user.cargo,
          role: res.user.role,
          allowedModules: res.user.allowedModules as never,
          permissionLevels: res.user.permissionLevels,
        })
        setEmbedState('done')
      } catch (err) {
        // Sin acceso a Horarios: pantalla de bloqueo, sin ofrecer otra forma de entrar.
        if (err instanceof ApiError && err.code === 'MODULE_DENIED') {
          clearCurrentUser()
          setEmbedError(MODULE_DENIED_MESSAGE)
          setEmbedState('denied')
          return
        }
        setEmbedError(err instanceof Error ? err.message : 'No fue posible abrir Horarios.')
        setEmbedState('error')
      }
    })()
  }, [embedded, embedState])

  // ── Dentro de turnos ─────────────────────────────────────────────────────
  if (embedded) {
    if (embedState === 'done') return children
    if (embedState === 'denied') {
      return (
        <div className="hz-center">
          <div role="alert" style={{ maxWidth: 380, textAlign: 'center' }}>
            <h1 style={{ fontSize: '1.2rem', margin: '0 0 0.5rem' }}>Sin acceso a Horarios</h1>
            <p className="hz-alert hz-alert--error">{embedError}</p>
            <button type="button" className="hz-btn hz-btn--primary" style={{ minHeight: 44 }} onClick={() => { setEmbedError(null); setEmbedState('idle') }}>
              Reintentar
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="hz-center">
        {embedState === 'error' ? (
          <div style={{ maxWidth: 380 }}>
            <p className="hz-alert hz-alert--error">{embedError}</p>
            <button type="button" className="hz-btn hz-btn--primary" onClick={() => { setEmbedError(null); setEmbedState('idle') }}>
              Reintentar
            </button>
            <p style={{ fontSize: '0.8rem', marginTop: '0.75rem' }}>
              Dentro de Klock no se pide documento ni PIN. Si persiste, recarga Klock.
            </p>
          </div>
        ) : <p>Abriendo Horarios…</p>}
      </div>
    )
  }

  // ── Enlace directo ───────────────────────────────────────────────────────
  if (!hasSession) {
    return <Navigate to="/login" replace />
  }

  const exp = getTokenExpiry(token!)
  const jwtExpired = exp !== null && now > exp

  if (jwtExpired) {
    const offline = !navigator.onLine
    if (offline && isOfflineSessionValid()) {
      return children
    }
    clearCurrentUser()
    return <Navigate to="/login" replace />
  }

  return children
}
