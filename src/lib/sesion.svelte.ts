import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { alPerderAcceso, llamar } from './api'
import { correoInterno } from './correo'
import { ErrorApp, mensajeDe } from './errores'
import { supabase } from './supabase'
import type { Perfil } from './tipos'

export const sesion = $state({
  perfil: null as Perfil | null,
  /** Por qué se ha vuelto a Entrar sin pedirlo. */
  aviso: null as string | null,
  cargando: true,
  /** No se ha podido leer la sesión guardada; se puede reintentar. */
  error: null as string | null,
})

// Los errores de Auth: sin red, datos que no valen (también una cuenta bloqueada) u otra cosa.
function errorDeAuth(error: { code?: string; status?: number; name?: string }): ErrorApp {
  if (error.status === 0 || isAuthRetryableFetchError(error)) return new ErrorApp('SIN_CONEXION')
  if (error.status === 400 || error.code === 'user_banned') return new ErrorApp('CREDENCIALES')
  return new ErrorApp('DESCONOCIDO')
}

function cerradaSinPedirlo() {
  sesion.perfil = null
  sesion.aviso = mensajeDe('SIN_ACCESO')
}

alPerderAcceso(() => {
  cerradaSinPedirlo()
  void supabase.auth.signOut({ scope: 'local' })
})

async function cargarPerfil() {
  sesion.perfil = await llamar<Perfil>('mi_perfil')
  sesion.aviso = null
}

/** Recupera la sesión guardada en el navegador. */
export async function iniciar() {
  sesion.cargando = true
  sesion.error = null
  try {
    const { data, error } = await supabase.auth.getSession()
    // Sin red no se puede renovar, pero la sesión sigue guardada: no hay que pedir la contraseña.
    if (error && isAuthRetryableFetchError(error)) throw new ErrorApp('SIN_CONEXION')
    if (data.session) await cargarPerfil()
    else sesion.perfil = null
  } catch (fallo) {
    const codigo = fallo instanceof ErrorApp ? fallo.codigo : 'DESCONOCIDO'
    // SIN_ACCESO ya lleva a Entrar con su aviso.
    if (codigo !== 'SIN_ACCESO') sesion.error = mensajeDe(codigo)
  } finally {
    sesion.cargando = false
  }
}

/** Avisa si Supabase cierra la sesión por su cuenta (caducada o cerrada en otra pestaña). Devuelve cómo dejar de oír. */
export function vigilar(): () => void {
  const { data } = supabase.auth.onAuthStateChange((evento) => {
    // Al salir a propósito el perfil ya está vacío.
    if (evento === 'SIGNED_OUT' && sesion.perfil) cerradaSinPedirlo()
  })
  return () => data.subscription.unsubscribe()
}

export async function entrar(usuario: string, contrasena: string): Promise<void> {
  sesion.aviso = null
  const { error } = await supabase.auth.signInWithPassword({
    email: correoInterno(usuario),
    password: contrasena,
  })
  if (error) throw errorDeAuth(error)
  await cargarPerfil()
}

export async function salir(): Promise<void> {
  sesion.perfil = null
  sesion.aviso = null
  // «local»: cierra este dispositivo, también sin conexión.
  await supabase.auth.signOut({ scope: 'local' })
}
