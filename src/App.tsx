import { useState } from 'react'
import './App.css'
import { api } from './api'
import { BingoModule } from './components/BingoModule'
import { MaintenanceModule } from './components/MaintenanceModule'
import type { Carton } from './types'

interface SesionJugador {
  id: number
  nombre: string
  token: string
}

type Section = 'game' | 'jugadores' | 'premios'

function cartonNumbers(carton: Carton) {
  try {
    const numbers = JSON.parse(carton.numerosJson) as number[]
    return Array.isArray(numbers) ? numbers : []
  } catch {
    return []
  }
}

function App() {
  const [session, setSession] = useState<SesionJugador | null>(() => {
    const stored = localStorage.getItem('bingo-session')
    return stored ? JSON.parse(stored) as SesionJugador : null
  })
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [loginError, setLoginError] = useState('')
  const [authMessage, setAuthMessage] = useState('')
  const [selectedCarton, setSelectedCarton] = useState<Carton | null>(null)
  const [available, setAvailable] = useState<Carton[]>([])
  const [choosing, setChoosing] = useState(false)
  const [section, setSection] = useState<Section>('game')

  const loadAvailable = async () => {
    const response = await api.get<Carton[]>('/api/Cartones')
    if (response.success) setAvailable(response.data ?? [])
  }

  const resetCartones = async () => {
    const response = await api.post<boolean>('/api/Cartones/liberar-todos', {})
    if (response.success) {
      setLoginError('')
      await loadAvailable()
    } else {
      setLoginError(response.message)
    }
  }

  const login = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoginError('')
    setAuthMessage('')
    const response = await api.post<{ id: number; nombre: string; token: string }>('/api/Auth/login', { nombre: name })
    if (!response.success || !response.data) {
      setLoginError(response.message)
      return
    }
    const nextSession = response.data
    localStorage.setItem('bingo-token', nextSession.token)
    localStorage.setItem('bingo-session', JSON.stringify(nextSession))
    setSession(nextSession)
    setChoosing(true)
    await loadAvailable()
  }

  const register = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoginError('')
    setAuthMessage('')
    const response = await api.post<{ id: number; nombre: string; email: string }>(
      '/api/Jugadores/crear-jugador',
      { id: 0, nombre: name, email },
    )
    if (!response.success) {
      setLoginError(response.message)
      return
    }
    setAuthMode('login')
    setEmail('')
    setAuthMessage('Jugador registrado. Ya puedes ingresar.')
  }

  const reserve = async (carton: Carton) => {
    if (!session) return
    const response = selectedCarton
      ? await api.post<Carton>('/api/Cartones/cambiar', {
          cartonAnteriorId: selectedCarton.id,
          cartonNuevoId: carton.id,
          jugadorId: session.id,
        })
      : await api.post<Carton>('/api/Cartones/reservar', { cartonId: carton.id, jugadorId: session.id })
    if (response.success && response.data) {
      setSelectedCarton(response.data)
      setChoosing(false)
      setSection('game')
    } else {
      setLoginError(response.message)
      await loadAvailable()
    }
  }

  const logout = () => {
    localStorage.removeItem('bingo-token')
    localStorage.removeItem('bingo-session')
    setSession(null)
    setSelectedCarton(null)
    setChoosing(false)
  }

  if (!session) {
    return (
      <main className="login-screen">
        <form className="login-panel" onSubmit={authMode === 'login' ? login : register}>
          <div className="family-mark">JC</div>
          <p className="eyebrow">Bingo familiar</p>
          <h1>Jacome Castro</h1>
          <label>
            Nombre
            <input value={name} onChange={(event) => setName(event.target.value)} required autoFocus />
          </label>
          {authMode === 'register' && (
            <label>
              Email
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </label>
          )}
          {loginError && <p className="feedback error">{loginError}</p>}
          {authMessage && <p className="feedback">{authMessage}</p>}
          <button className="primary-button" type="submit">
            {authMode === 'login' ? 'Ingresar' : 'Registrar'}
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              setLoginError('')
              setAuthMessage('')
              setEmail('')
              setAuthMode((current) => current === 'login' ? 'register' : 'login')
            }}
          >
            {authMode === 'login' ? 'Registrar jugador' : 'Volver a ingresar'}
          </button>
        </form>
      </main>
    )
  }

  if (choosing || !selectedCarton) {
    return (
      <div className="app-shell">
        <header className="family-header">
          <div className="family-mark" aria-hidden="true">JC</div>
          <div><p>Familia</p><h1>Jacome Castro</h1></div>
          <button className="secondary-button" onClick={logout}>Salir</button>
        </header>
        <main className="selection-screen">
          <p className="eyebrow">Hola, {session.nombre}</p>
          <h2>{selectedCarton ? 'Cambiar cartón' : 'Selecciona tu cartón'}</h2>
          <p>Los cartones seleccionados dejan de estar disponibles para otros jugadores.</p>
          {loginError && <p className="feedback error">{loginError}</p>}
          <div className="selection-grid">
            <button className="secondary-button" type="button" onClick={() => void resetCartones()}>
              Reiniciar todos los cartones
            </button>
            {available.map((carton) => (
                <button
                  className={`card-choice ${!carton.disponible ? 'card-choice-unavailable' : ''}`}
                  key={carton.id}
                  onClick={() => void reserve(carton)}
                  disabled={!carton.disponible}
                >
                <strong>{carton.nombre}</strong>
                <div className="card-choice-grid" aria-label={`Números de ${carton.nombre}`}>
                  {cartonNumbers(carton).slice(0, 25).map((number, index) => (
                    <span key={`${carton.id}-${index}`}>{number}</span>
                  ))}
                </div>
                  {!carton.disponible && <span className="card-choice-x" aria-hidden="true">×</span>}
                  <small>{carton.disponible ? 'Disponible' : 'Seleccionado'}</small>
              </button>
            ))}
            {!available.length && <p>No hay cartones disponibles.</p>}
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <header className="family-header">
        <div className="family-mark" aria-hidden="true">JC</div>
        <div><p>Familia</p><h1>Jacome Castro</h1></div>
        <nav aria-label="Secciones principales">
          <button className={section === 'game' ? 'active' : ''} onClick={() => setSection('game')}>Mi cartón</button>
          <button className={section === 'jugadores' ? 'active' : ''} onClick={() => setSection('jugadores')}>Jugadores</button>
          <button className={section === 'premios' ? 'active' : ''} onClick={() => setSection('premios')}>Premios</button>
          <button onClick={() => { setChoosing(true); void loadAvailable() }}>Cambiar cartón</button>
          <button onClick={logout}>Salir</button>
        </nav>
      </header>
      <main>
        {section === 'game' && <BingoModule carton={selectedCarton} playerName={session.nombre} />}
        {section === 'jugadores' && <MaintenanceModule kind="jugadores" />}
        {section === 'premios' && <MaintenanceModule kind="premios" />}
      </main>
    </div>
  )
}

export default App
