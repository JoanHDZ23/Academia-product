import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleAlert, Inbox, MessageCircle, WifiOff, X } from 'lucide-react'
import { waLink } from '../../lib/whatsapp'

/** Estado de vista para el arnés del diseñador (§3.5). */
export type ViewState = 'loading' | 'empty' | 'error' | 'offline' | 'ready'

/** true mientras el navegador dice que hay red. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}

export function Skeleton({ rows = 4, card = false }: { rows?: number; card?: boolean }) {
  return (
    <div className="ac-skeleton" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => <div key={i} className={`ac-skel${card ? ' ac-skel--card' : ''}`} />)}
    </div>
  )
}

const STATE_ICON = { empty: Inbox, error: CircleAlert, offline: WifiOff } as const

/**
 * Bloque de estado vacío / error / sin conexión con acción opcional.
 * `icon` acepta un ícono de lucide-react; sin él se usa el del tipo de estado.
 */
export function StateBlock({ kind = 'empty', icon, title, text, action }: {
  kind?: 'empty' | 'error' | 'offline'; icon?: ReactNode; title: string; text?: ReactNode; action?: ReactNode
}) {
  const Fallback = STATE_ICON[kind]
  // Compatibilidad: los emojis que lleguen como texto se cambian por el ícono del estado.
  const glyph = icon && typeof icon !== 'string' ? icon : <Fallback size={22} strokeWidth={2} />
  return (
    <div className={`ac-state ac-state--${kind}`} role={kind === 'error' ? 'alert' : undefined}>
      <span className="ac-state__icon" aria-hidden="true">{glyph}</span>
      <p className="ac-state__title">{title}</p>
      {text && <p className="ac-state__text">{text}</p>}
      {action}
    </div>
  )
}

export function OfflineBanner({ children }: { children?: ReactNode }) {
  return (
    <div className="ac-banner ac-banner--offline" role="status">
      <WifiOff className="ac-banner__icon" size={18} aria-hidden="true" />
      {/* TEXTO */}
      <span><strong>Sin conexión.</strong> {children ?? 'Algunas acciones quedan deshabilitadas hasta que vuelva la red.'}</span>
    </div>
  )
}

/**
 * Hoja (dialog) accesible: pantalla completa en móvil, panel lateral en escritorio.
 * Foco al abrir, Escape cierra y el foco vuelve a donde estaba.
 */
export function Sheet({ open, title, subtitle, onClose, children, footer, labelledBy = 'ac-sheet-title', testId, dataState }: {
  open: boolean; title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode
  labelledBy?: string; testId?: string; dataState?: ViewState
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const t = window.setTimeout(() => panelRef.current?.focus(), 0)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      prev?.focus?.()
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="ac-sheet" data-testid={testId} data-state={dataState}>
      <button type="button" className="ac-sheet__backdrop" aria-label="Cerrar" tabIndex={-1} onClick={onClose} />
      <div className="ac-sheet__panel" role="dialog" aria-modal="true" aria-labelledby={labelledBy} ref={panelRef} tabIndex={-1}>
        <header className="ac-sheet__head">
          <div className="ac-sheet__heading">
            <h2 id={labelledBy} className="ac-sheet__title">{title}</h2>
            {subtitle && <p className="ac-sheet__sub">{subtitle}</p>}
          </div>
          <button type="button" className="ac-sheet__close" aria-label="Cerrar" onClick={onClose}><X size={20} aria-hidden="true" /></button>
        </header>
        <div className="ac-sheet__body">{children}</div>
        {footer && <footer className="ac-sheet__foot">{footer}</footer>}
      </div>
    </div>
  )
}

/**
 * Enlace de WhatsApp armado antes del clic (requisito de Safari). Sin teléfono:
 * queda deshabilitado con el motivo y, si se da `onEdit`, un enlace para editar.
 */
export function WhatsAppLink({ phone, text, label = 'Avisar al acudiente', onEdit }: {
  phone?: string | null; text: string; label?: string; onEdit?: () => void
}) {
  const href = waLink(phone ?? null, text)
  if (!href) {
    return (
      <span className="ac-item__actions">
        {/* TEXTO */}
        <span className="ac-wa" aria-disabled="true"><MessageCircle size={16} aria-hidden="true" />Sin teléfono del acudiente</span>
        {onEdit && <button type="button" className="ac-linkbtn" onClick={onEdit}>Editar</button>}
      </span>
    )
  }
  return <a className="ac-wa" href={href} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} aria-hidden="true" />{label}</a>
}
