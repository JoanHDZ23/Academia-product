import { apiRequest, type InstitutionSettings } from './api'

const KEY = 'academia:settings:v1'

/**
 * Configuración de la institución (GET /settings, vale para cualquier rol).
 * Se guarda en el teléfono para decidir los métodos de marcación sin red.
 */
export async function loadInstitutionSettings(token: string): Promise<InstitutionSettings> {
  try {
    const res = await apiRequest<{ settings?: InstitutionSettings }>('/settings', { token })
    const settings = res?.settings ?? {}
    try { localStorage.setItem(KEY, JSON.stringify(settings)) } catch { /* sin almacenamiento */ }
    return settings
  } catch {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') as InstitutionSettings } catch { return {} }
  }
}
