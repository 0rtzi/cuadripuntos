export interface Persona {
  id: string
  nombre: string
  inicial: string
  color: string
}

/** Lo que devuelve mi_perfil. */
export interface Perfil extends Persona {
  usuario: string
  admin: boolean
}

export type Categoria = 'deporte' | 'comida' | 'planes' | 'viajes' | 'retos'
export type TipoActividad = 'compartida' | 'individual'

/** Lo que devuelve votaciones_abiertas. */
export interface Votacion {
  id: string
  tipo: 'alta' | 'cambio' | 'retirada'
  nombre: string
  categoria: Categoria
  tipo_actividad: TipoActividad
  puntos: number | null
  puntos_antes: number | null
  autor: string
  vence_en: string
  han_votado: number
  activas: number
  mi_voto: boolean | null
  es_mia: boolean
}

/** Lo que devuelve catalogo. */
export interface Actividad {
  id: string
  nombre: string
  categoria: Categoria
  tipo: TipoActividad
  puntos: number
  puntos_proximo_anio: number
  retirada_desde: number | null
  aprobada_el: string
}

/** Lo que devuelve ultimas_votaciones. */
export interface Resultado {
  nombre: string
  tipo: Votacion['tipo']
  aprobada: boolean
  si: number
  no: number
  cerrada_el: string
}
