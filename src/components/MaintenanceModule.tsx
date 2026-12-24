import { useEffect, useState, type FormEvent } from 'react'
import Swal from 'sweetalert2'
import { api } from '../api'
import type { FieldError, Jugador, Premio } from '../types'

type EntityKind = 'jugadores' | 'premios'

interface MaintenanceModuleProps {
  kind: EntityKind
}

function fieldErrors(errors?: FieldError[]) {
  if (!errors?.length) return ''
  return errors.map((error) => `${error.campo}: ${error.errores.join(', ')}`).join(' | ')
}

export function MaintenanceModule({ kind }: MaintenanceModuleProps) {
  const isPlayers = kind === 'jugadores'
  const [jugadores, setJugadores] = useState<Jugador[]>([])
  const [premios, setPremios] = useState<Premio[]>([])
  const [nombre, setNombre] = useState('')
  const [email, setEmail] = useState('')
  const [rol, setRol] = useState('Jugador')
  const [orden, setOrden] = useState(1)
  const [donadoPor, setDonadoPor] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<FieldError[]>()
  const [loading, setLoading] = useState(false)

  const load = async () => {
    setLoading(true)
    setMessage('')
    try {
      if (isPlayers) {
        const response = await api.get<Jugador[]>('/api/Jugadores/obtener-jugadores')
        if (response.success) setJugadores(response.data ?? [])
        else setMessage(response.message)
      } else {
        const response = await api.get<Premio[]>('/api/Premios/obtener-premios')
        if (response.success) setPremios(response.data ?? [])
        else setMessage(response.message)
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No fue posible cargar los datos')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let ignore = false

    const loadInitial = async () => {
      try {
        if (isPlayers) {
          const response = await api.get<Jugador[]>('/api/Jugadores/obtener-jugadores')
          if (!ignore && response.success) setJugadores(response.data ?? [])
        } else {
          const response = await api.get<Premio[]>('/api/Premios/obtener-premios')
          if (!ignore && response.success) setPremios(response.data ?? [])
        }
      } finally {
        if (!ignore) setLoading(false)
      }
    }

    void loadInitial()
    return () => {
      ignore = true
    }
  }, [kind, isPlayers])

  const reset = () => {
    setNombre('')
    setEmail('')
    setRol('Jugador')
    setOrden(1)
    setDonadoPor('')
    setEditingId(null)
    setErrors(undefined)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setMessage('')
    setErrors(undefined)
    const response = isPlayers
      ? editingId
        ? await api.put<Jugador>('/api/Jugadores/actualizar-jugador', { id: editingId, nombre, email: email || '', rol })
        : await api.post<Jugador>('/api/Jugadores/crear-jugador', { id: 0, nombre, email: '', rol: 'Jugador' })
      : editingId
        ? await api.put<Premio>('/api/Premios/actualizar-premio', { id: editingId, nombre, orden, donadoPor })
        : await api.post<Premio>('/api/Premios/crear-premio', { id: 0, nombre, orden, donadoPor })

    if (response.success) {
      reset()
      setMessage(response.message)
      await load()
    } else {
      setErrors(response.errors)
      setMessage(`${response.message}${fieldErrors(response.errors) ? ` — ${fieldErrors(response.errors)}` : ''}`)
    }
  }

  const editPlayer = (jugador: Jugador) => {
    setEditingId(jugador.id)
    setNombre(jugador.nombre)
    setEmail(jugador.email)
    setRol(jugador.rol || 'Jugador')
  }

  const editPrize = (premio: Premio) => {
    setEditingId(premio.id)
    setNombre(premio.nombre)
    setOrden(premio.orden)
    setDonadoPor(premio.donadoPor)
  }

  const remove = async (id: number) => {
    const result = await Swal.fire({
      title: '¿Eliminar este registro?',
      text: isPlayers ? 'El jugador será eliminado.' : 'El premio será eliminado.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#d33',
    })
    if (!result.isConfirmed) return

    const response = isPlayers
      ? await api.delete<boolean>('/api/Jugadores/eliminar-jugador', { id })
      : await api.delete<boolean>('/api/Premios/eliminar-premio', { id })
    if (response.success) {
      setMessage(response.message)
      await load()
      await Swal.fire({
        icon: 'success',
        title: 'Eliminado',
        text: response.message,
        confirmButtonColor: '#6757ed',
      })
    } else {
      setErrors(response.errors)
      setMessage(response.message)
      await Swal.fire({
        icon: 'error',
        title: 'No se pudo eliminar',
        text: response.message,
        confirmButtonColor: '#6757ed',
      })
    }
  }

  return (
    <section className="module">
      <div className="module-heading">
        <div>
          <p className="eyebrow">Mantenimiento</p>
          <h2>{isPlayers ? 'Jugadores' : 'Premios'}</h2>
        </div>
      </div>

      <div className="maintenance-grid">
        <form className="panel form-panel" onSubmit={submit}>
          <h3>{editingId ? 'Editar' : 'Agregar'} {isPlayers ? 'jugador' : 'premio'}</h3>
          <label>
            Nombre
            <input value={nombre} onChange={(event) => setNombre(event.target.value)} required />
          </label>
          {isPlayers && (
            <label>
              Rol
              <select value={rol} onChange={(event) => setRol(event.target.value)}>
                <option value="Jugador">Jugador</option>
                <option value="Admin">Admin</option>
              </select>
            </label>
          )}
          {!isPlayers && (
            <>
              <label>
                Orden
                <input type="number" value={orden} onChange={(event) => setOrden(Number(event.target.value))} required />
              </label>
              <label>
                Donado por
                <input value={donadoPor} onChange={(event) => setDonadoPor(event.target.value)} required />
              </label>
            </>
          )}
          <div className="form-actions">
            <button className="primary-button" type="submit">{editingId ? 'Guardar' : 'Agregar'}</button>
            {editingId && <button type="button" className="secondary-button" onClick={reset}>Cancelar</button>}
          </div>
          {message && <p className={errors ? 'feedback error' : 'feedback'}>{message}</p>}
        </form>

        <div className="panel table-panel">
          {loading ? <p>Cargando...</p> : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>{isPlayers ? 'Rol' : 'Orden / Donado por'}</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {(isPlayers ? jugadores : premios).map((item) => (
                    <tr key={item.id}>
                      <td>{item.nombre}</td>
                      <td>{isPlayers ? (item as Jugador).rol || 'Jugador' : `${(item as Premio).orden} — ${(item as Premio).donadoPor}`}</td>
                      <td>
                        <button className="text-button" onClick={() => isPlayers ? editPlayer(item as Jugador) : editPrize(item as Premio)}>Editar</button>
                        <button className="text-button danger" onClick={() => void remove(item.id)}>Eliminar</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
