import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, CalendarClock, Loader2, LogIn } from 'lucide-react'
import { ApiError, apiRequest, type LoginResponse, type LoginStepResponse } from '../lib/api'
import { getCurrentToken, getCurrentUser, isOfflineSessionValid, setCurrentToken, setCurrentUser } from '../lib/auth-storage'
import { isEmbedded } from '../lib/embed-context'

type Step = 'document' | 'pin' | 'create-pin'

/**
 * Ingreso a Horarios por el enlace del proyecto: número de documento + PIN.
 *  - Alumnos: los crea la institución o se registran con el enlace de invitación.
 *  - Empleados: los de turnos, con su mismo documento.
 * La primera vez cada persona crea su PIN (4 a 6 números).
 */
export default function LoginPage() {
  const navigate = useNavigate()
  const embedded = isEmbedded()
  const [step, setStep] = useState<Step>('document')
  const [documento, setDocumento] = useState('')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [nombre, setNombre] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pinRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (embedded) { navigate('/dashboard', { replace: true }); return }
    if (getCurrentUser() && getCurrentToken() && isOfflineSessionValid()) navigate('/dashboard', { replace: true })
  }, [navigate, embedded])

  useEffect(() => { if (step !== 'document') pinRef.current?.focus() }, [step])

  const finish = (r: LoginResponse) => {
    setCurrentToken(r.token)
    setCurrentUser({
      id: r.user.id,
      companyId: r.user.companyId,
      nombreCompleto: r.user.nombreCompleto,
      correo: r.user.correo,
      cargo: r.user.cargo,
      role: r.user.role,
      positionId: r.user.positionId,
      allowedModules: r.user.allowedModules as never,
      permissionLevels: r.user.permissionLevels,
    })
    navigate('/dashboard', { replace: true })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const doc = documento.trim()
    if (!doc) { setError('Ingresa tu número de documento.'); return }
    const body: Record<string, string> = { numeroDocumento: doc }
    if (step === 'pin') {
      if (!/^\d{4,6}$/.test(pin)) { setError('El PIN tiene de 4 a 6 números.'); return }
      body.pin = pin
    }
    if (step === 'create-pin') {
      if (!/^\d{4,6}$/.test(pin)) { setError('El PIN debe tener de 4 a 6 números.'); return }
      if (pin !== pin2) { setError('Los dos PIN no coinciden.'); return }
      body.newPin = pin
    }
    setBusy(true)
    try {
      const r = await apiRequest<LoginStepResponse>('/auth/login', { method: 'POST', body })
      if (r.step === 'pin') { setStep('pin'); setPin(''); return }
      if (r.step === 'create-pin') { setStep('create-pin'); setNombre(r.nombre ?? ''); setPin(''); setPin2(''); return }
      finish(r)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible iniciar sesión.')
      if (err instanceof ApiError && err.status === 401 && step !== 'document') setPin('')
    } finally {
      setBusy(false)
    }
  }

  const back = () => { setStep('document'); setPin(''); setPin2(''); setError(null) }

  if (embedded) return <div className="hz-center">Abriendo Horarios…</div>

  const pinInput = (value: string, set: (v: string) => void, label: string, ref?: typeof pinRef) => (
    <div className="hz-field">
      <label className="hz-label">{label}</label>
      <input ref={ref} className="hz-input hz-input--pin" type="password" inputMode="numeric" autoComplete={step === 'create-pin' ? 'new-password' : 'current-password'}
        maxLength={6} value={value} onChange={(e) => set(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="••••" aria-label={label} />
    </div>
  )

  return (
    <>
      <div className="hz-auth__logo"><span className="hz-brand__icon"><CalendarClock size={26} /></span></div>
      <h1>Horarios</h1>
      <p className="hz-auth__lead">
        {step === 'document' && 'Ingresa con el documento registrado por tu institución.'}
        {step === 'pin' && 'Escribe tu PIN para continuar.'}
        {step === 'create-pin' && `${nombre ? `Hola ${nombre}. ` : ''}Es tu primer ingreso: crea un PIN de 4 a 6 números.`}
      </p>

      {error && <p role="alert" className="hz-alert hz-alert--error">{error}</p>}

      <form onSubmit={(e) => void submit(e)} noValidate>
        <div className="hz-field">
          <label className="hz-label" htmlFor="hz-doc">Número de documento</label>
          <input id="hz-doc" className="hz-input" inputMode="numeric" autoComplete="username" value={documento}
            onChange={(e) => setDocumento(e.target.value)} readOnly={step !== 'document'} placeholder="Ej. 1045678901" autoFocus />
        </div>
        {step === 'pin' && pinInput(pin, setPin, 'PIN', pinRef)}
        {step === 'create-pin' && (
          <>
            {pinInput(pin, setPin, 'Nuevo PIN', pinRef)}
            {pinInput(pin2, setPin2, 'Repite el PIN')}
            <p className="hz-alert hz-alert--info">Guárdalo: lo pedirá cada vez que ingreses. Si lo olvidas, pide a tu institución que lo reinicie.</p>
          </>
        )}
        <button type="submit" className="hz-btn hz-btn--primary" disabled={busy}>
          {busy ? <Loader2 size={18} className="hz-spin" /> : <LogIn size={18} />}
          {step === 'document' ? 'Continuar' : step === 'pin' ? 'Ingresar' : 'Crear PIN e ingresar'}
        </button>
      </form>

      {step !== 'document' && (
        <div style={{ textAlign: 'center', marginTop: '0.75rem' }}>
          <button type="button" className="hz-btn hz-btn--ghost" onClick={back}><ArrowLeft size={16} /> Otro documento</button>
        </div>
      )}

      <p className="hz-auth__foot">
        ¿Eres alumno y tienes un enlace de invitación? Ábrelo para registrarte.
      </p>
      <p className="hz-auth__foot" style={{ marginTop: '0.35rem' }}>
        <button type="button" className="hz-link" onClick={() => navigate('/registro-institucion')}>Registrar institución</button>
      </p>
    </>
  )
}
