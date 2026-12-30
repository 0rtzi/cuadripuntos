import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { alPerderAcceso, cambiarDeSesion, generacionActual, leerSesion, llamar } from './api'
import { correoInterno } from './correo'
import { ErrorApp, mensajeDe } from './errores'
import { clienteTemporal, supabase } from './supabase'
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
  cambiarDeSesion()
  sesion.perfil = null
  sesion.aviso = mensajeDe('SIN_ACCESO')
}

function perderAcceso() {
  cerradaSinPedirlo()
  void supabase.auth.signOut({ scope: 'local' })
}

alPerderAcceso(perderAcceso)

/** Pide el perfil. Si entretanto la sesión se ha cerrado o es otra, la respuesta no se usa. */
export async function cargarPerfil(generacion = generacionActual()) {
  const perfil = await llamar<Perfil>('mi_perfil')
  if (generacion !== generacionActual()) return
  sesion.perfil = perfil
  sesion.aviso = null
}

/** Recupera la sesión guardada en el navegador. */
export async function iniciar() {
  sesion.cargando = true
  sesion.error = null
  const generacion = generacionActual()
  try {
    // Sin red no se puede renovar, pero la sesión sigue guardada: se ofrece reintentar, no pedir la contraseña.
    if (await leerSesion()) await cargarPerfil(generacion)
    else sesion.perfil = null
  } catch (fallo) {
    const codigo = fallo instanceof ErrorApp ? fallo.codigo : 'DESCONOCIDO'
    // SIN_ACCESO ya lleva a Entrar con su aviso, y el fallo de una sesión ya cerrada no importa.
    if (codigo !== 'SIN_ACCESO' && generacion === generacionActual()) sesion.error = mensajeDe(codigo)
  } finally {
    sesion.cargando = false
  }
}

/** Avisa si Supabase cierra la sesión por su cuenta (caducada o cerrada en otra pestaña). Devuelve cómo dejar de oír. */
export function vigilar(): () => void {
  const { data } = supabase.auth.onAuthStateChange((evento) => {
    // Al salir a propósito el perfil ya está vacío. Sin perfil pero leyendo la sesión guardada (o sin haber podido),
    // es que Auth la ha rechazado al abrir la web: también hay que explicarlo.
    if (evento === 'SIGNED_OUT' && (sesion.perfil || sesion.cargando || sesion.error)) cerradaSinPedirlo()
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
  cambiarDeSesion()
  await cargarPerfil()
}

export async function salir(): Promise<void> {
  cambiarDeSesion()
  sesion.perfil = null
  sesion.aviso = null
  // «local»: cierra este dispositivo, también sin conexión.
  await supabase.auth.signOut({ scope: 'local' })
}

// Lo que contesta Auth cuando la sesión con la que se le habla ya no existe.
function fallarCambio(error: { code?: string; status?: number; name?: string }, generacion: number): never {
  const muerta =
    error.name === 'AuthSessionMissingError' ||
    error.status === 401 ||
    error.status === 403 ||
    error.code === 'user_banned'
  if (muerta) {
    if (generacion === generacionActual()) perderAcceso()
    throw new ErrorApp('SIN_ACCESO')
  }
  if (error.code === 'same_password') throw new ErrorApp('CONTRASENA_IGUAL')
  if (error.code === 'weak_password') throw new ErrorApp('CONTRASENA_DEBIL')
  const fallo = errorDeAuth(error)
  throw fallo.codigo === 'CREDENCIALES' ? new ErrorApp('DESCONOCIDO') : fallo
}

/**
 * Cambia la contraseña propia, comprobando antes la actual. auth-js guarda la sesión cada vez que una de estas
 * llamadas termina, también si entretanto se ha salido o ha entrado otra persona: por eso se hacen con clientes
 * temporales y la sesión guardada no se escribe nunca.
 */
export async function cambiarContrasena(actual: string, nueva: string): Promise<void> {
  if (!sesion.perfil) throw new ErrorApp('SIN_ACCESO')
  const generacion = generacionActual()
  const exigirLaMisma = () => {
    if (generacion !== generacionActual()) throw new ErrorApp('SIN_ACCESO')
  }

  const comprobador = clienteTemporal()
  const comprobacion = await comprobador.auth.signInWithPassword({
    email: correoInterno(sesion.perfil.usuario),
    password: actual,
  })
  if (comprobacion.error) {
    exigirLaMisma()
    if (comprobacion.error.code === 'user_banned') fallarCambio(comprobacion.error, generacion)
    const fallo = errorDeAuth(comprobacion.error)
    throw fallo.codigo === 'CREDENCIALES' ? new ErrorApp('CONTRASENA_ACTUAL') : fallo
  }
  await comprobador.auth.signOut({ scope: 'local' })

  const guardada = await leerSesion()
  exigirLaMisma()
  // En otra pestaña puede haber entrado otra persona: su contraseña no se toca.
  if (!guardada || guardada.user.id !== comprobacion.data.user.id) throw new ErrorApp('SIN_ACCESO')
  // Con un token a punto de caducar, setSession lo renovaría y dejaría inservible el de la sesión guardada.
  if ((guardada.expires_at ?? 0) * 1000 - Date.now() < 10_000) throw new ErrorApp('SIN_CONEXION')

  // Al cambiar la contraseña, Auth cierra todas las sesiones menos la que lo pide. Por eso se pide con una copia de
  // la guardada, y este cliente no cierra sesión: cerraría la de verdad.
  const emisor = clienteTemporal()
  const copia = await emisor.auth.setSession({
    access_token: guardada.access_token,
    refresh_token: guardada.refresh_token,
  })
  exigirLaMisma()
  if (copia.error) fallarCambio(copia.error, generacion)
  const { error } = await emisor.auth.updateUser({ password: nueva })
  if (error) fallarCambio(error, generacion)
}
