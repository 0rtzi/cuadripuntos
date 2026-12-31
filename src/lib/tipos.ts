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
  creada_en: string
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

/** Lo que devuelve estado_temporada y usan las pantallas. */
export interface Temporada {
  hoy: string
  anio: number
  /** Del 1 al 5 de enero, el año anterior, que todavía admite cambios. */
  margen_anio: number | null
  /** Los que faltan para el próximo destape: el del año del margen, si lo hay, o el de la temporada. */
  dias: number
  destapados: number[]
}

/** Lo que devuelve mis_pistas. */
export type Pistas =
  | { faltan: number; categorias?: undefined }
  | {
      faltan: 0
      categorias: { categoria: Categoria; decimos: number }[]
      /** De 0 a 4, de enero a diciembre. */
      meses: number[]
      mejor_mes: number
      companero: { id: string; nombre: string } | null
    }

export interface Participante {
  id: string
  nombre: string
  estado: 'sin_responder' | 'confirmada' | 'no_estuvo'
}

/** Lo que devuelve mis_registros. */
export interface Registro {
  id: string
  actividad: string
  nombre: string
  categoria: Categoria
  puntos: number
  fecha: string
  es_mio: boolean
  mi_estado: Participante['estado']
  puntua: boolean
  editable: boolean
  /** Las demás. Sin nadie, la actividad es individual. */
  personas: Participante[]
}

/** Lo que devuelve pendientes. */
export interface Pendiente {
  registro: string
  actividad: string
  nombre: string
  fecha: string
  creada_en: string
  creado_por: string
  personas: Participante[]
}
