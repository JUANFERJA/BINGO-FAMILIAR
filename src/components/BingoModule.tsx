import { HubConnection, HubConnectionBuilder } from '@microsoft/signalr'
import { jsPDF } from 'jspdf'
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
  isPresenter: boolean
}

export function BingoModule({ carton, playerName, isPresenter }: BingoModuleProps) {
  const [premios, setPremios] = useState<Premio[]>([])
  const [cards, setCards] = useState<Card[]>([])
  const [called, setCalled] = useState<number[]>([])
  const [currentNumber, setCurrentNumber] = useState<number | null>(null)
  const [claim, setClaim] = useState<'linea' | 'bingo' | null>(null)
  const [confirmedPlayerIds, setConfirmedPlayerIds] = useState<number[]>([])
  const [selectedPrize, setSelectedPrize] = useState('')
  const [assignments, setAssignments] = useState<PremioAsignado[]>([])
  const [message, setMessage] = useState('')
  const [isDrawing, setIsDrawing] = useState(false)
  const [spinningNumber, setSpinningNumber] = useState<number | null>(null)
  const connectionRef = useRef<HubConnection | null>(null)
  const spinIntervalRef = useRef<number | null>(null)
  const spinTimeoutRef = useRef<number | null>(null)

  const announceNumber = useCallback((number: number) => {
    if (!('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    const letter = columns.find((column) => number >= column.start && number <= column.end)?.letter ?? ''
    const announcement = new SpeechSynthesisUtterance(`${letter} ${number}`)
    announcement.lang = 'es-ES'
    announcement.rate = 0.85
    window.speechSynthesis.speak(announcement)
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
      announceNumber(number)
    }, 1700)
  }, [announceNumber])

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
    if (assignments.some((assignment) =>
      assignment.tipoLogro.toLowerCase() === claim.toLowerCase()))
    {
      setMessage(claim === 'linea'
        ? 'Ya se asignó el único premio disponible para línea.'
        : 'Ya se asignó el premio de bingo.')
      return
    }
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
    setClaim(null)
    setConfirmedPlayerIds([])
    setMessage(`Premio asignado a ${response.data.jugadorNombre}.`)
  }

  const resetCartones = async () => {
    try {
      await connectionRef.current?.invoke('ResetCartones')
      setMessage('Todos los cartones fueron reiniciados.')
    } catch {
      setMessage('Solo el presentador puede reiniciar los cartones.')
    }
  }

  const resetPremios = async () => {
    try {
      await connectionRef.current?.invoke('ResetPremios')
      setAssignments([])
      setMessage('Los premios asignados fueron reiniciados.')
    } catch {
      setMessage('Solo el presentador puede reiniciar los premios.')
    }
  }

  const downloadWinnersPdf = () => {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    pdf.setFillColor(21, 92, 50)
    pdf.rect(0, 0, 210, 38, 'F')
    pdf.setTextColor(255, 255, 255)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(20)
    pdf.text('FAMILIA JACOME CASTRO', 105, 16, { align: 'center' })
    pdf.setFontSize(13)
    pdf.text('Lista navidena de ganadores', 105, 27, { align: 'center' })
    pdf.setTextColor(30, 45, 35)
    pdf.setFontSize(12)

    let y = 52
    pdf.setFillColor(255, 241, 191)
    pdf.roundedRect(18, 42, 174, 18, 3, 3, 'F')
    pdf.setFont('helvetica', 'bold')
    pdf.text('Jugador', 24, 53)
    pdf.text('Premio', 85, 53)
    pdf.text('Logro', 163, 53)
    pdf.setFont('helvetica', 'normal')

    if (assignments.length === 0) {
      pdf.text('No hubo premios asignados.', 24, y + 18)
    } else {
      assignments.forEach((assignment, index) => {
        if (y > 245) {
          pdf.addPage()
          y = 24
        }
        if (index % 2 === 0) {
          pdf.setFillColor(244, 250, 246)
          pdf.rect(18, y - 7, 174, 12, 'F')
        }
        pdf.text(assignment.jugadorNombre, 24, y)
        pdf.text(assignment.premioNombre.slice(0, 30), 85, y)
        pdf.text(assignment.tipoLogro === 'bingo' ? 'Bingo' : 'Linea', 163, y)
        y += 15
      })
    }

    pdf.setFillColor(185, 28, 50)
    pdf.rect(0, 279, 210, 18, 'F')
    pdf.setTextColor(255, 255, 255)
    pdf.setFontSize(11)
    pdf.text('Feliz Navidad - Familia Jacome Castro', 105, 290, { align: 'center' })
    pdf.save(`ganadores-bingo-${new Date().toISOString().slice(0, 10)}.pdf`)
  }

  const finishGame = async () => {
    if (!window.confirm('¿Finalizar el juego, descargar el PDF y reiniciar datos?')) return
    downloadWinnersPdf()
    const response = await api.post<boolean>('/api/Notificaciones/finalizar-reiniciar', {})
    if (response.success) {
      localStorage.removeItem('bingo-token')
      localStorage.removeItem('bingo-session')
      setMessage('PDF descargado y juego reiniciado.')
      window.setTimeout(() => window.location.reload(), 500)
    } else {
      setMessage(response.message)
    }
  }

  const assignedPrizeIds = new Set(assignments.map((assignment) => assignment.premioId))
  const availablePrizes = premios.filter((prize) => !assignedPrizeIds.has(prize.id))

  return (
    <section className="bingo-layout">
      <aside className="game-console panel">
        <p className="eyebrow">Mesa principal</p>
        <h2>Control de partida</h2>
        <div className={`drawn-number number-draw ${isDrawing ? 'is-drawing' : ''}`} aria-live="polite">
          <span>Último número</span>
          <strong>{isDrawing ? (spinningNumber ?? '--') : (currentNumber ?? '--')}</strong>
        </div>
        <button className="draw-button" onClick={drawNumber} disabled={!isPresenter || isDrawing}>
          {isPresenter ? 'Cantar número' : 'Solo el presentador canta'}
        </button>
        {isPresenter && (
          <>
            <button className="secondary-button" type="button" onClick={() => void resetCartones()}>
              Reiniciar cartones
            </button>
            <button className="secondary-button" type="button" onClick={() => void resetPremios()}>
              Reiniciar premios
            </button>
            <button className="secondary-button" type="button" onClick={() => void finishGame()}>
              Finalizar juego y descargar PDF
            </button>
          </>
        )}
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
