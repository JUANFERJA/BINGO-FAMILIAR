import { HubConnection, HubConnectionBuilder } from '@microsoft/signalr'
import { useCallback, useEffect, useRef, useState } from 'react'
import { API_BASE_URL, api } from '../api'
import type { Carton, Premio, PremioAsignado } from '../types'

interface Card {
  playerId: number
  playerName: string
  numbers: number[][]
  marked: number[]
}

const columns = [
  { letter: 'B', start: 1, end: 15 },
  { letter: 'I', start: 16, end: 30 },
  { letter: 'N', start: 31, end: 45 },
  { letter: 'G', start: 46, end: 60 },
  { letter: 'O', start: 61, end: 75 },
]

function randomItem(items: number[]) {
  return items[Math.floor(Math.random() * items.length)]
}

function hasLine(card: Card) {
  for (let row = 0; row < 5; row += 1) {
    if (card.numbers[row].every((number) => card.marked.includes(number))) return true
  }
  for (let column = 0; column < 5; column += 1) {
    if (card.numbers.every((row) => card.marked.includes(row[column]))) return true
  }
  if (card.numbers.every((row, index) => card.marked.includes(row[index]))) return true
  if (card.numbers.every((row, index) => card.marked.includes(row[4 - index]))) return true
  return false
}

interface BingoModuleProps {
  carton: Carton
  playerName: string
}

export function BingoModule({ carton, playerName }: BingoModuleProps) {
  const [premios, setPremios] = useState<Premio[]>([])
  const [cards, setCards] = useState<Card[]>([])
  const [called, setCalled] = useState<number[]>([])
  const [currentNumber, setCurrentNumber] = useState<number | null>(null)
  const [claim, setClaim] = useState<'linea' | 'bingo' | null>(null)
  const [confirmedPlayerIds, setConfirmedPlayerIds] = useState<number[]>([])
  const [selectedPrize, setSelectedPrize] = useState('')
  const [assignments, setAssignments] = useState<PremioAsignado[]>([])
  const [message, setMessage] = useState('')
  const [isPresenter, setIsPresenter] = useState(false)
  const [isDrawing, setIsDrawing] = useState(false)
  const [spinningNumber, setSpinningNumber] = useState<number | null>(null)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const soundEnabledRef = useRef(true)
  const connectionRef = useRef<HubConnection | null>(null)
  const spinIntervalRef = useRef<number | null>(null)
  const spinTimeoutRef = useRef<number | null>(null)

  useEffect(() => {
    soundEnabledRef.current = soundEnabled
  }, [soundEnabled])

  const playBingoJingle = useCallback(() => {
    if (!soundEnabledRef.current) return
    const AudioContextClass = window.AudioContext
    if (!AudioContextClass) return

    const context = new AudioContextClass()
    const frequencies = [523.25, 587.33, 659.25, 698.46, 783.99]
    const starts = [0, 0.16, 0.32, 0.48, 0.64]
    starts.forEach((start, index) => {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'triangle'
      oscillator.frequency.value = frequencies[index]
      gain.gain.setValueAtTime(0.0001, context.currentTime + start)
      gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + start + 0.13)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(context.currentTime + start)
      oscillator.stop(context.currentTime + start + 0.14)
    })
    window.setTimeout(() => void context.close(), 1100)
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const chant = new SpeechSynthesisUtterance('B I N G O. Bingo was his name-o!')
        chant.lang = 'en-US'
        chant.rate = 0.85
        window.setTimeout(() => window.speechSynthesis.speak(chant), 850)
      }
  }, [])

  const animateCalledNumber = useCallback((number: number) => {
    if (spinIntervalRef.current !== null) window.clearInterval(spinIntervalRef.current)
    if (spinTimeoutRef.current !== null) window.clearTimeout(spinTimeoutRef.current)

    setIsDrawing(true)
    spinIntervalRef.current = window.setInterval(() => {
      setSpinningNumber(Math.floor(Math.random() * 75) + 1)
    }, 70)

    spinTimeoutRef.current = window.setTimeout(() => {
      if (spinIntervalRef.current !== null) window.clearInterval(spinIntervalRef.current)
      spinIntervalRef.current = null
      setSpinningNumber(null)
      setCurrentNumber(number)
      setCalled((current) => current.includes(number) ? current : [...current, number])
      setIsDrawing(false)
      playBingoJingle()
    }, 1700)
  }, [playBingoJingle])

  useEffect(() => {
    const connection = new HubConnectionBuilder()
      .withUrl(`${API_BASE_URL}/api/notificationHub`, {
        accessTokenFactory: () => localStorage.getItem('bingo-token') ?? '',
      })
      .withAutomaticReconnect()
      .build()

    connectionRef.current = connection

    connection.on('GameState', (numbers: number[], current: number | null) => {
      setCalled(numbers)
      setCurrentNumber(current)
    })
    connection.on('NumberCalled', (number: number) => {
      animateCalledNumber(number)
    })
    connection.on('PresenterChanged', (presenterConnectionId: string | null) => {
      setIsPresenter(presenterConnectionId === connection.connectionId)
    })

    void connection.start().catch(() => {
      setMessage('No se pudo conectar al servicio de sincronización.')
    })

    return () => {
      connectionRef.current = null
      if (spinIntervalRef.current !== null) window.clearInterval(spinIntervalRef.current)
      if (spinTimeoutRef.current !== null) window.clearTimeout(spinTimeoutRef.current)
      void connection.stop()
    }
  }, [animateCalledNumber])

  useEffect(() => {
    void (async () => {
      const numbers = JSON.parse(carton.numerosJson) as number[]
      setCards([{
        playerId: carton.jugadorId ?? 0,
        playerName,
        numbers: Array.from({ length: 5 }, (_, row) => numbers.slice(row * 5, row * 5 + 5)),
        marked: [],
      }])
      const prizesResponse = await api.get<Premio[]>('/api/Premios/obtener-premios')
      if (prizesResponse.success) setPremios([...(prizesResponse.data ?? [])].sort((a, b) => a.orden - b.orden))
      const assignmentsResponse = await api.get<PremioAsignado[]>('/api/PremiosAsignados/obtener')
      if (assignmentsResponse.success) setAssignments(assignmentsResponse.data ?? [])
    })()
  }, [carton, playerName])

  const drawNumber = () => {
    const available = Array.from({ length: 75 }, (_, index) => index + 1).filter((number) => !called.includes(number))
    if (!available.length || isDrawing) {
      setMessage('Ya se cantaron todos los números.')
      return
    }
    const number = randomItem(available)
    void connectionRef.current?.invoke('CallNumber', number).catch(() => {
      setMessage('No se pudo enviar el número cantado.')
    })
  }

  const toggleMark = (cardIndex: number, number: number) => {
    if (!called.includes(number)) {
      setMessage('Solo puedes marcar números que ya hayan sido cantados.')
      return
    }
    setCards((current) => current.map((card, index) => {
      if (index !== cardIndex) return card
      return {
        ...card,
        marked: card.marked.includes(number)
          ? card.marked.filter((markedNumber) => markedNumber !== number)
          : [...card.marked, number],
      }
    }))
  }

  const verify = (type: 'linea' | 'bingo') => {
    const winners = cards.filter((card) =>
      type === 'bingo'
        ? card.numbers.flat().every((number) => card.marked.includes(number))
        : hasLine(card),
    )
    if (winners.length) {
      setClaim(type)
      setConfirmedPlayerIds(winners.map((card) => card.playerId))
      setMessage(`${type === 'bingo' ? 'Bingo' : 'Línea'} confirmado por el sistema.`)
    } else {
      setClaim(null)
      setConfirmedPlayerIds([])
      setMessage(`${type === 'bingo' ? 'Bingo' : 'Línea'} no confirmado. El cartón no cumple el patrón.`)
    }
  }

  const assignPrize = async (playerId: number) => {
    if (!selectedPrize || !claim) return
    const response = await api.post<PremioAsignado>('/api/PremiosAsignados/asignar', {
      jugadorId: playerId,
      premioId: Number(selectedPrize),
      tipoLogro: claim,
    })
    if (!response.success || !response.data) {
      setMessage(response.message)
      return
    }
    setAssignments((current) => [...current, response.data!])
    setSelectedPrize('')
    setMessage(`Premio asignado a ${response.data.jugadorNombre}.`)
  }

  const assignedPrizeIds = new Set(assignments.map((assignment) => assignment.premioId))
  const availablePrizes = premios.filter((prize) => !assignedPrizeIds.has(prize.id))

  return (
    <section className="bingo-layout">
      <aside className="game-console panel">
        <p className="eyebrow">Mesa principal</p>
        <h2>Control de partida</h2>
        <div className={`drawn-number bolillero ${isDrawing ? 'is-drawing' : ''}`} aria-live="polite">
          <span>Último número</span>
          <div className="bolillero-cage" aria-hidden="true">
            <i /><i /><i /><i /><i /><i />
            <strong>{isDrawing ? (spinningNumber ?? '--') : (currentNumber ?? '--')}</strong>
          </div>
        </div>
        <button className="draw-button" onClick={drawNumber} disabled={!isPresenter || isDrawing}>
          {isPresenter ? 'Cantar número' : 'Solo el presentador canta'}
        </button>
        <button className="sound-button" type="button" onClick={() => setSoundEnabled((current) => !current)}>
          {soundEnabled ? '♪ Sonido activado' : '♪ Sonido apagado'}
        </button>
        <div className="called-list">
          <span>Cantados</span>
          <div>{called.map((number) => <b key={number}>{number}</b>)}</div>
        </div>
        <div className="claim-actions">
          <button onClick={() => verify('linea')}>Cantar línea</button>
          <button onClick={() => verify('bingo')}>Cantar bingo</button>
        </div>
        {message && <p className="feedback">{message}</p>}
      </aside>

      <div className="cards-area">
        <div className="cards-heading">
          <div>
            <p className="eyebrow">Cartones activos</p>
            <h2>Jacome Castro</h2>
          </div>
          {claim && confirmedPlayerIds.length > 0 && (
            <div className="prize-assignment">
              <select value={selectedPrize} onChange={(event) => setSelectedPrize(event.target.value)}>
                <option value="">Selecciona premio</option>
                {availablePrizes.map((prize) => (
                  <option key={prize.id} value={prize.id}>
                    {prize.orden}. {prize.nombre} — donado por {prize.donadoPor}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="cards-grid">
          {cards.map((card, cardIndex) => (
            <article className="bingo-card" key={card.playerId}>
              <h3>{card.playerName}</h3>
              <div className="bingo-grid">
                {columns.map((column) => <b key={column.letter}>{column.letter}</b>)}
                {card.numbers.flat().map((number) => (
                  <button
                    key={number}
                    className={card.marked.includes(number) ? 'marked' : ''}
                    onClick={() => toggleMark(cardIndex, number)}
                    disabled={!called.includes(number)}
                    title={called.includes(number) ? 'Marcar número' : 'Número aún no cantado'}
                  >
                    {number}
                  </button>
                ))}
              </div>
              {claim && confirmedPlayerIds.includes(card.playerId) && (
                <button className="assign-button" onClick={() => void assignPrize(card.playerId)} disabled={!selectedPrize}>
                  Asignar premio
                </button>
              )}
            </article>
          ))}
        </div>

        <div className="panel prize-table-panel">
          <h3>Premios asignados</h3>
          {assignments.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Jugador</th>
                    <th>Premio</th>
                    <th>Logro</th>
                  </tr>
                </thead>
                <tbody>
                  {assignments.map((assignment) => (
                    <tr key={assignment.id}>
                      <td>{assignment.jugadorNombre}</td>
                      <td>{assignment.premioNombre}</td>
                      <td>{assignment.tipoLogro === 'bingo' ? 'Bingo' : 'Línea'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p>No hay premios asignados.</p>}
        </div>
      </div>
    </section>
  )
}
