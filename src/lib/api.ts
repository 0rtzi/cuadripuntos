import { FunctionsFetchError, FunctionsHttpError, isAuthRetryableFetchError } from '@supabase/supabase-js'
import type { Accion } from '../../supabase/functions/admin-usuarios/logica'
import { ErrorApp } from './errores'
import { supabase } from './supabase'

let perderAcceso = () => {}
let olvidar = () => {}

// Cambia cada vez que se abre o se cierra una sesión. Lo que conteste tarde a una anterior ya no cuenta.
let generacion = 0

export function cambiarDeSesion() {
  generacion++
  olvidar()
}

/** Lo que se guarda de una persona se apunta aquí para borrarse cuando deja de estar dentro. */
export function alCambiarDeSesion(hacer: () => void) {
  olvidar = hacer
}

export const generacionActual = () => generacion

/** La sesión se apunta aquí para cerrarse cuando el servidor deja de reconocerla. */
export function alPerderAcceso(hacer: () => void) {
  perderAcceso = hacer
}

/**
 * La sesión guardada, renovada si ha caducado. Si no se puede renovar (sin red o Auth caído) lanza SIN_CONEXION:
 * la sesión sigue guardada, y una llamada enviada así iría sin firmar y se tomaría por un acceso perdido.
 */
export async function leerSesion() {
  // auth-js recuerda 60 s una renovación fallida y la repite sin probar la red: «Reintentar» no serviría hasta pasado
  // el minuto. No hay forma pública de olvidarla; tests/web/renovacion.test.ts avisa si este nombre interno cambia.
  ;(supabase.auth as unknown as { lastRefreshFailure: unknown }).lastRefreshFailure = null
  const { data, error } = await supabase.auth.getSession()
  if (error && isAuthRetryableFetchError(error)) throw new ErrorApp('SIN_CONEXION')
  return data.session
}

export async function llamar<T>(funcion: string, args?: object): Promise<T> {
  const enviadaEn = generacion
  await leerSesion()
  const { data, error, status } = await supabase.rpc(funcion, args as Record<string, unknown> | undefined)
  if (!error) return data as T
  if (status === 0) throw new ErrorApp('SIN_CONEXION')
  if (status === 401 || error.message === 'SIN_ACCESO') {
    if (enviadaEn === generacion) perderAcceso()
    throw new ErrorApp('SIN_ACCESO')
  }
  // Las funciones de la base de datos lanzan su código como mensaje.
  throw new ErrorApp(error.message, error.details || undefined)
}

/** Lo que necesita la clave secreta lo hace la Edge Function admin-usuarios. */
export async function administrar(accion: Accion): Promise<void> {
  const enviadaEn = generacion
  await leerSesion()
  const { error } = await supabase.functions.invoke('admin-usuarios', { body: accion })
  if (!error) return
  if (error instanceof FunctionsFetchError) throw new ErrorApp('SIN_CONEXION')
  if (!(error instanceof FunctionsHttpError)) throw new ErrorApp('DESCONOCIDO')

  const respuesta = error.context as Response
  const cuerpo = (await respuesta.json().catch(() => null)) as { error?: string } | null
  if (respuesta.status === 401 || cuerpo?.error === 'SIN_ACCESO') {
    if (enviadaEn === generacion) perderAcceso()
    throw new ErrorApp('SIN_ACCESO')
  }
  throw new ErrorApp(cuerpo?.error ?? 'DESCONOCIDO')
}
