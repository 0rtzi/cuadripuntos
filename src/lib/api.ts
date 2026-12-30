import { ErrorApp } from './errores'
import { supabase } from './supabase'

let perderAcceso = () => {}

/** La sesión se apunta aquí para cerrarse cuando el servidor deja de reconocerla. */
export function alPerderAcceso(hacer: () => void) {
  perderAcceso = hacer
}

export async function llamar<T>(funcion: string, args?: object): Promise<T> {
  const { data, error, status } = await supabase.rpc(funcion, args as Record<string, unknown> | undefined)
  if (!error) return data as T
  if (status === 0) throw new ErrorApp('SIN_CONEXION')
  if (status === 401 || error.message === 'SIN_ACCESO') {
    perderAcceso()
    throw new ErrorApp('SIN_ACCESO')
  }
  // Las funciones de la base de datos lanzan su código como mensaje.
  throw new ErrorApp(error.message, error.details || undefined)
}
