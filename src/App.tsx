import { HubConnectionBuilder, type HubConnection } from '@microsoft/signalr'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import './App.css'
import { API_BASE_URL, api } from './api'
import Swal from 'sweetalert2'
import { BingoModule } from './components/BingoModule'
import { MaintenanceModule } from './components/MaintenanceModule'
import type { Carton, Premio } from './types'

interface SesionJugador {
  id: number
  nombre: string
  rol: string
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
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [loginError, setLoginError] = useState('')
  const [authMessage, setAuthMessage] = useState('')
  const [selectedCarton, setSelectedCarton] = useState<Carton | null>(null)
  const [available, setAvailable] = useState<Carton[]>([])
  const [choosing, setChoosing] = useState(false)
  const [section, setSection] = useState<Section>('game')
  const [donationOpen, setDonationOpen] = useState(false)
  const [giftName, setGiftName] = useState('')
  const [donorName, setDonorName] = useState('')
  const appConnectionRef = useRef<HubConnection | null>(null)
  const isAdmin = session?.rol === 'Admin'

  const loadAvailable = async () => {
    const response = await api.get<Carton[]>('/api/Cartones')
    const cartones = response.success ? (response.data ?? []) : []
    setAvailable(cartones)
    return cartones
  }

  const restorePlayerCarton = async (jugadorId: number) => {
    const cartones = await loadAvailable()
    const assignedCarton = cartones.find((carton) =>
      !carton.disponible && carton.jugadorId === jugadorId)
    setSelectedCarton(assignedCarton ?? null)
    setChoosing(!assignedCarton)
    return assignedCarton ?? null
  }

  useEffect(() => {
    if (!session) return

    void (async () => {
      const response = await api.get<Carton[]>('/api/Cartones')
      const cartones = response.success ? (response.data ?? []) : []
      const assignedCarton = cartones.find((carton) =>
        !carton.disponible && carton.jugadorId === session.id)
      setAvailable(cartones)
      setSelectedCarton(assignedCarton ?? null)
      setChoosing(!assignedCarton)
    })()

    const connection = new HubConnectionBuilder()
      .withUrl(`${API_BASE_URL}/api/notificationHub`, {
        accessTokenFactory: () => localStorage.getItem('bingo-token') ?? '',
      })
      .withAutomaticReconnect()
      .build()
    appConnectionRef.current = connection

    connection.on('CartonChanged', (cartonId: number, disponible: boolean) => {
      setAvailable((current) => current.map((carton) =>
        carton.id === cartonId ? { ...carton, disponible } : carton))
    })
    connection.on('CartonesReset', () => {
      void loadAvailable()
    })

    void connection.start().catch(() => {
      setLoginError('No se pudo conectar al servicio de sincronización.')
    })

    return () => {
      appConnectionRef.current = null
      void connection.stop()
    }
  }, [session])

  const resetCartones = async () => {
    try {
      await appConnectionRef.current?.invoke('ResetCartones')
      setLoginError('')
      await loadAvailable()
    } catch {
      setLoginError('Solo el presentador puede reiniciar los cartones.')
    }
  }

  const login = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoginError('')
    setAuthMessage('')
    const response = await api.post<{ id: number; nombre: string; rol: string; token: string }>('/api/Auth/login', { nombre: name })
    if (!response.success || !response.data) {
      setLoginError(response.message)
      return
    }
    const nextSession = response.data
    localStorage.setItem('bingo-token', nextSession.token)
    localStorage.setItem('bingo-session', JSON.stringify(nextSession))
    setSession(nextSession)
    await restorePlayerCarton(nextSession.id)
  }

  const register = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoginError('')
    setAuthMessage('')
    const response = await api.post<{ id: number; nombre: string }>(
      '/api/Jugadores/crear-jugador',
      { id: 0, nombre: name, email: '', rol: 'Jugador' },
    )
    if (!response.success) {
      setLoginError(response.message)
      return
    }
    setAuthMode('login')
    setAuthMessage('')
    await Swal.fire({
      icon: 'success',
      title: 'Usuario registrado',
      text: 'Tu registro fue exitoso. Ya puedes ingresar.',
      confirmButtonText: 'Ingresar',
      confirmButtonColor: '#6757ed',
    })
  }

  const donateGift = async (event: FormEvent) => {
    event.preventDefault()
    const premiosResponse = await api.get<Premio[]>('/api/Premios/obtener-premios')
    const nextOrder = premiosResponse.success
      ? Math.max(0, ...(premiosResponse.data ?? []).map((premio) => premio.orden)) + 1
      : 1
    const response = await api.post<Premio>('/api/Premios/crear-premio', {
      id: 0,
      nombre: giftName,
      orden: nextOrder,
      donadoPor: donorName,
    })
    if (response.success) {
      setGiftName('')
      setDonorName('')
      setDonationOpen(false)
      setAuthMessage('¡Gracias! Tu regalo fue agregado.')
    } else {
      setLoginError(response.message)
    }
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
          {authMessage && <p className="feedback">{authMessage}</p>}
          <div className="selection-actions">
            {isAdmin && (
              <button className="secondary-button" type="button" onClick={() => void resetCartones()}>
                Reiniciar todos los cartones
              </button>
            )}
            <button className="donate-gift-button" type="button" onClick={() => setDonationOpen(true)}>
              🎁 Donar un regalo
            </button>
          </div>
          {donationOpen && (
            <div className="donation-panel panel">
              <h3>Donar un regalo</h3>
              <form onSubmit={donateGift}>
                <label>
                  Regalo
                  <input value={giftName} onChange={(event) => setGiftName(event.target.value)} required />
                </label>
                <label>
                  Nombre de quien dona
                  <input value={donorName} onChange={(event) => setDonorName(event.target.value)} required />
                </label>
                <div className="form-actions">
                  <button className="primary-button" type="submit">Agregar regalo</button>
                  <button className="secondary-button" type="button" onClick={() => setDonationOpen(false)}>Cancelar</button>
                </div>
              </form>
            </div>
          )}
          <div className="selection-grid">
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
          <button className="donate-gift-nav" onClick={() => setDonationOpen(true)}>🎁 Donar regalo</button>
          <button onClick={logout}>Salir</button>
        </nav>
      </header>
      <main>
        {donationOpen && (
          <div className="donation-panel panel">
            <h3>Donar un regalo</h3>
            <form onSubmit={donateGift}>
              <label>
                Regalo
                <input value={giftName} onChange={(event) => setGiftName(event.target.value)} required />
              </label>
              <label>
                Nombre de quien dona
                <input value={donorName} onChange={(event) => setDonorName(event.target.value)} required />
              </label>
              <div className="form-actions">
                <button className="primary-button" type="submit">Agregar regalo</button>
                <button className="secondary-button" type="button" onClick={() => setDonationOpen(false)}>Cancelar</button>
              </div>
            </form>
          </div>
        )}
        {section === 'game' && <BingoModule carton={selectedCarton} playerName={session.nombre} isPresenter={isAdmin} />}
        {section === 'jugadores' && <MaintenanceModule kind="jugadores" />}
        {section === 'premios' && <MaintenanceModule kind="premios" />}
      </main>
    </div>
  )
}

export default App
