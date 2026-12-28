/**
 * Calidad del rostro en cada cuadro de la cámara: decide si se puede capturar y
 * qué indicarle a la persona. Sin dependencias (se prueba sin cámara).
 */
export type FaceBox = { x: number; y: number; width: number; height: number }

export type FaceFrame = {
  /** Rostros detectados en el cuadro (el más grande es el de la persona). */
  boxes: FaceBox[]
  videoWidth: number
  videoHeight: number
  /** Brillo medio de la zona del rostro, 0–255 (null si no se pudo medir). */
  brightness: number | null
  /** Caja del cuadro anterior (para saber si la persona está quieta). */
  previous?: FaceBox | null
}

export type FaceAssessment = { ok: boolean; hint: string; box: FaceBox | null }

export const FACE_RULES = {
  minWidth: 0.3,     // ancho mínimo del rostro respecto al cuadro
  maxWidth: 0.85,    // demasiado cerca: se corta la cara
  maxOffsetX: 0.18,  // desplazamiento máximo del centro
  maxOffsetY: 0.2,
  minBrightness: 55,
  maxBrightness: 225,
  maxMove: 0.05,     // movimiento máximo entre cuadros para considerarlo quieto
} as const

export function largestBox(boxes: FaceBox[]): FaceBox | null {
  return boxes.reduce<FaceBox | null>((a, b) => (!a || b.width * b.height > a.width * a.height ? b : a), null)
}

export function assessFace(f: FaceFrame): FaceAssessment {
  const vw = f.videoWidth || 1
  const vh = f.videoHeight || 1
  const box = largestBox(f.boxes)
  if (!box) return { ok: false, hint: 'Centra tu rostro en el círculo', box: null }
  const main = box.width * box.height
  // Otra cara casi tan grande: hay dos personas frente a la cámara.
  if (f.boxes.some((b) => b !== box && b.width * b.height > main * 0.5)) {
    return { ok: false, hint: 'Solo debe aparecer una persona', box }
  }
  const w = box.width / vw
  if (w < FACE_RULES.minWidth) return { ok: false, hint: 'Acércate un poco más', box }
  if (w > FACE_RULES.maxWidth) return { ok: false, hint: 'Aléjate un poco', box }
  const cx = (box.x + box.width / 2) / vw - 0.5
  const cy = (box.y + box.height / 2) / vh - 0.5
  if (Math.abs(cx) > FACE_RULES.maxOffsetX || Math.abs(cy) > FACE_RULES.maxOffsetY) {
    return { ok: false, hint: 'Centra tu rostro en el círculo', box }
  }
  if (f.brightness !== null && f.brightness < FACE_RULES.minBrightness) return { ok: false, hint: 'Busca un lugar con más luz', box }
  if (f.brightness !== null && f.brightness > FACE_RULES.maxBrightness) return { ok: false, hint: 'Hay demasiada luz detrás o sobre ti', box }
  if (f.previous) {
    const move = Math.hypot(
      (box.x + box.width / 2 - (f.previous.x + f.previous.width / 2)) / vw,
      (box.y + box.height / 2 - (f.previous.y + f.previous.height / 2)) / vh,
    )
    if (move > FACE_RULES.maxMove) return { ok: false, hint: 'Quédate quieto un momento', box }
  }
  return { ok: true, hint: 'No te muevas, la foto se tomará automáticamente', box }
}

/** Promedio de varios descriptores (más estable que uno solo); null si no hay. */
export function averageDescriptors(list: Array<Float32Array | number[]>): Float32Array | null {
  const valid = list.filter((d) => d && d.length === 128)
  if (!valid.length) return null
  const out = new Float32Array(128)
  for (const d of valid) for (let i = 0; i < 128; i++) out[i] += d[i] / valid.length
  return out
}
