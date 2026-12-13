import { useSyncExternalStore } from 'react'
import { Eye } from 'lucide-react'
import { ACCESS_CHANGED_EVENT, getAccessLevel } from '../lib/access-level'

function subscribe(cb: () => void) {
  window.addEventListener(ACCESS_CHANGED_EVENT, cb)
  return () => window.removeEventListener(ACCESS_CHANGED_EVENT, cb)
}

/** Aviso fijo "Solo lectura" (no aparece para quien puede editar). */
export function ReadOnlyBanner() {
  const level = useSyncExternalStore(subscribe, getAccessLevel, () => null)
  if (level !== 'view') return null
  return (
    <div role="status" className="hz-alert hz-alert--info" style={{ margin: 0, borderRadius: 0, display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
      <Eye size={16} aria-hidden="true" />
      <span>Solo lectura. Puedes consultar, pero no guardar cambios.</span>
    </div>
  )
}
