import { Wrench } from 'lucide-react'
import { NetworkError, errorMessage, isMissingEndpoint } from '../../lib/api'
import { StateBlock, type ViewState } from './ui'

/** Estado de una lista: además de los de la vista, 'missing' = el servidor aún no tiene la ruta. */
export type ListState<T> = { status: ViewState | 'missing'; data: T; error?: string }

export function stateFromError<T>(err: unknown, data: T, fallback: string): ListState<T> {
  if (isMissingEndpoint(err)) return { status: 'missing', data }
  if (err instanceof NetworkError) return { status: 'offline', data, error: 'Sin conexión.' }
  return { status: 'error', data, error: errorMessage(err, fallback) }
}

export function MissingEndpoint() {
  return (
    <StateBlock icon={<Wrench size={22} />} title="Esta sección aún no está disponible"
      text="El servidor de tu institución todavía no tiene esta función. Se activará con la próxima actualización." />
  )
}

