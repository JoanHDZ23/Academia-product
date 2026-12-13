import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './horarios.css'
import './academia-flows.css'
import App from './App.tsx'
// Captura el contexto embebido (companyId/user/role/companyName) desde la URL
// ANTES de que el router modifique la ubicación.
import { isEmbedded } from './lib/embed-context'
import { isKlockOrigin, listenForBrand } from './lib/brand'
isEmbedded()
// Hereda el color de la empresa que envía Klock (brand:update); sin mensaje se queda el azul.
listenForBrand(isKlockOrigin, { brand: '--hz-primary', brandHover: '--hz-primary-dark', brandText: '--hz-primary', brandSoft: '--hz-primary-bg', brandOn: '--hz-on-primary' })

// ── Service Worker (PWA) ───────────────────────────────────────────────────
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  import('virtual:pwa-register').then(({ registerSW }) => {
    registerSW({
      onNeedRefresh() {
        console.info('[Klock Academia SW] Nueva versión disponible.')
      },
      onOfflineReady() {
        console.info('[Klock Academia SW] App lista para funcionar sin conexión.')
      },
    })
  }).catch(() => { /* modo dev sin SW */ })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
