export interface Jugador {
  id: number
  nombre: string
  email: string
  rol: string
}

export interface Premio {
  id: number
  nombre: string
  orden: number
  donadoPor: string
}

export interface PremioAsignado {
  id: number
  jugadorId: number
  jugadorNombre: string
  premioId: number
  premioNombre: string
  tipoLogro: string
  detalleLogro: string
  fechaAsignacion: string
}

export interface Carton {
  id: number
  nombre: string
  numerosJson: string
  disponible: boolean
  jugadorId?: number
}

export interface ResponseDto<T> {
  success: boolean
  message: string
  data?: T
  errors?: FieldError[]
}

export interface FieldError {
  campo: string
  errores: string[]
}
