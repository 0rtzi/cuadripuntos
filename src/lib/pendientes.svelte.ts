// Cuántas cosas esperan respuesta: el número del icono de Inicio.
import { alCambiarDeSesion, llamar } from './api'
import { sesion } from './sesion.svelte'
import type { Pendiente, Votacion } from './tipos'

/** Null es que no se sabe, y entonces no se enseña ninguno. */
export const porResponder = $state({ numero: null as number | null })

let peticiones = 0

// El número es de quien estaba dentro: ni se conserva ni vale lo que conteste tarde.
alCambiarDeSesion(() => {
  peticiones++
  porResponder.numero = null
})

/** Pide lo que espera respuesta y pone el número al día. Si se pide otra vez entretanto, cuenta la petición más nueva. */
export async function pedirPendientes(): Promise<{ quedadas: Pendiente[]; votaciones: Votacion[] }> {
  const esta = ++peticiones
  try {
    const [quedadas, votaciones] = await Promise.all([
      llamar<Pendiente[]>('pendientes'),
      llamar<Votacion[]>('votaciones_abiertas'),
    ])
    const numero = quedadas.length + votaciones.filter((v) => v.mi_voto === null).length
    if (esta === peticiones) porResponder.numero = numero
    return { quedadas, votaciones }
  } catch (fallo) {
    if (esta === peticiones) porResponder.numero = null
    throw fallo
  }
}

/** Tras responder en cualquier pantalla. Sin sesión no hay nada que contar. */
export async function recontar() {
  if (sesion.perfil) await pedirPendientes().catch(() => {})
}
