import { HubConnection, HubConnectionBuilder } from '@microsoft/signalr'
import { jsPDF } from 'jspdf'
import { useCallback, useEffect, useRef, useState } from 'react'
import Swal from 'sweetalert2'
import { API_BASE_URL, api } from '../api'
import type { Carton, Premio, PremioAsignado } from '../types'
import marcoNavideno from '../assets/images/marco_navideño.png'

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

function lineDetails(card: Card) {
  const details: string[] = []
  card.numbers.forEach((row, index) => {
    if (row.every((number) => card.marked.includes(number)))
      details.push(`Linea ${index + 1}`)
  })
  columns.forEach((column, index) => {
    if (card.numbers.every((row) => card.marked.includes(row[index])))
      details.push(`Linea ${column.letter}`)
  })
  if (card.numbers.every((row, index) => card.marked.includes(row[index])))
    details.push('Linea diagonal izquierda')
  if (card.numbers.every((row, index) => card.marked.includes(row[4 - index])))
    details.push('Linea diagonal derecha')
  return details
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
  const [claimDetail, setClaimDetail] = useState('')
  const [confirmedPlayerIds, setConfirmedPlayerIds] = useState<number[]>([])
  const [selectedPrize, setSelectedPrize] = useState('')
  const [assignments, setAssignments] = useState<PremioAsignado[]>([])
  const [message, setMessage] = useState('')
  const [isDrawing, setIsDrawing] = useState(false)
  const [spinningNumber, setSpinningNumber] = useState<number | null>(null)
  const [manualNumber, setManualNumber] = useState('')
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
    connection.on('BolilleroReset', () => {
      setCalled([])
      setCurrentNumber(null)
      setSpinningNumber(null)
      setIsDrawing(false)
      setMessage('El bolillero fue reiniciado.')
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

  const sendManualNumber = () => {
    const number = Number(manualNumber)
    if (!Number.isInteger(number) || number < 1 || number > 75) {
      setMessage('Ingresa un número válido entre 1 y 75.')
      return
    }
    if (called.includes(number)) {
      setMessage(`El número ${number} ya fue cantado.`)
      return
    }
    void connectionRef.current?.invoke('CallNumber', number).then(() => {
      setManualNumber('')
    }).catch(() => {
      setMessage('No se pudo enviar el número manual.')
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
    const winners = cards.filter((card) => type === 'bingo'
      ? card.numbers.flat().every((number) => card.marked.includes(number))
      : hasLine(card))
    if (winners.length) {
      setClaim(type)
      setConfirmedPlayerIds(winners.map((card) => card.playerId))
      setClaimDetail(type === 'bingo'
        ? 'Bingo completo'
        : [...new Set(winners.flatMap(lineDetails))].join(' / '))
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
      detalleLogro: claimDetail,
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

  const resetBolillero = async () => {
    try {
      await connectionRef.current?.invoke('ResetBolillero')
      setCalled([])
      setCurrentNumber(null)
      setMessage('El bolillero fue reiniciado.')
    } catch {
      setMessage('Solo el administrador puede reiniciar el bolillero.')
    }
  }

  const imageToDataUrl = async (url: string) => {
    const response = await fetch(url)
    const blob = await response.blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  }

  const downloadWinnersPdf = async () => {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const frame = await imageToDataUrl(marcoNavideno)
    pdf.addImage(frame, 'PNG', 6, 0, 198, 297)
    pdf.setTextColor(30, 45, 35)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(17)
    pdf.text('Bingo de la Familia Jacome Castro', 105, 50, { align: 'center' })
    pdf.setFontSize(12)
    pdf.text('Ganadores', 105, 61, { align: 'center' })

    let y = 72
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(10)
    if (assignments.length === 0) {
      pdf.text('No hubo premios asignados.', 105, y, { align: 'center' })
    } else {
      assignments.forEach((assignment) => {
        if (y > 235) {
          pdf.addPage()
          pdf.addImage(frame, 'PNG', 6, 0, 198, 297)
          y = 72
        }
        pdf.setFont('helvetica', 'bold')
        pdf.text(assignment.jugadorNombre, 24, y)
        pdf.setFont('helvetica', 'normal')
        pdf.text(assignment.premioNombre.slice(0, 28), 72, y)
        pdf.text(assignment.detalleLogro || (assignment.tipoLogro === 'bingo' ? 'Bingo completo' : 'Linea'), 24, y + 5)
        y += 15
      })
    }
    pdf.save(`ganadores-bingo-${new Date().toISOString().slice(0, 10)}.pdf`)
  }

  const finishGame = async () => {
    const result = await Swal.fire({
      title: '¿Finalizar el juego?',
      text: 'Se descargará el PDF y se reiniciarán los datos del juego.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, finalizar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#d33',
    })
    if (!result.isConfirmed) return

    await downloadWinnersPdf()
    const response = await api.post<boolean>('/api/Notificaciones/finalizar-reiniciar', {})
    if (response.success) {
      localStorage.removeItem('bingo-token')
      localStorage.removeItem('bingo-session')
      await Swal.fire({
        icon: 'success',
        title: 'Juego finalizado',
        text: 'PDF descargado y juego reiniciado.',
        confirmButtonColor: '#6757ed',
      })
      window.location.reload()
    } else {
      setMessage(response.message)
      await Swal.fire({
        icon: 'error',
        title: 'No se pudo finalizar',
        text: response.message,
        confirmButtonColor: '#6757ed',
      })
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
        {isPresenter ? (
          <>
            <button className="draw-button" onClick={drawNumber} disabled={isDrawing}>
              Sortear número automático
            </button>
            <div className="manual-number-panel">
              <label htmlFor="manual-number">Número cantado manualmente</label>
              <div className="manual-number-actions">
                <input
                  id="manual-number"
                  type="number"
                  min="1"
                  max="75"
                  value={manualNumber}
                  onChange={(event) => setManualNumber(event.target.value)}
                />
                <button type="button" onClick={sendManualNumber} disabled={isDrawing || !manualNumber}>
                  Enviar número
                </button>
              </div>
            </div>
          </>
        ) : (
          <button className="draw-button" disabled>
            Solo el administrador puede sortear
          </button>
        )}
        {isPresenter && (
          <>
            <button className="secondary-button" type="button" onClick={() => void resetBolillero()}>
              Reiniciar bolillero
            </button>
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
