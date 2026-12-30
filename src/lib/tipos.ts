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
