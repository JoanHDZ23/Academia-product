import { useEffect } from 'react'
import { apiRequest } from '../../lib/api'
import { flush } from '../../lib/attendance-queue'
import type { Notify } from './shared'

/**
 * A1 — Envía la cola offline del pase de lista: al montar, al volver la red,
 * al volver a la pestaña (visibilitychange) y con el botón "Reintentar".
 */
export function useQueueFlush(token: string, userId: string, notify: Notify, onSent?: () => void) {
  useEffect(() => {
    if (!token || !userId) return
    let alive = true
    const run = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      const r = await flush(userId, (body) => apiRequest('/academic-attendance/docente/confirmar-estudiantes', { method: 'POST', token, body }))
      if (!alive) return
      // TEXTO
      if (r.sent.length) { notify('success', `${r.sent.length} lista(s) guardada(s) sin conexión ya se enviaron.`); onSent?.() }
      for (const d of r.dropped) notify('error', `No se pudo enviar la lista de ${d.label ?? 'una clase'}: ${d.reason}`)
    }
    void run()
    const onVisible = () => { if (document.visibilityState === 'visible') void run() }
    window.addEventListener('online', run)
    window.addEventListener('academia:queue-flush', run)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.removeEventListener('online', run)
      window.removeEventListener('academia:queue-flush', run)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [token, userId, notify, onSent])
}
