// Los códigos que llegan del servidor o del navegador, en castellano.
const MENSAJES = new Map([
  ['SIN_ACCESO', 'Tu sesión se ha cerrado. Vuelve a entrar.'],
  ['SOLO_ADMIN', 'Esto solo puede hacerlo quien administra.'],
  ['SIN_CONEXION', 'No hay conexión. Lo que has escrito sigue aquí.'],
  ['CREDENCIALES', 'El usuario o la contraseña no coinciden.'],
])

export const mensajeDe = (codigo: string): string =>
  MENSAJES.get(codigo) ?? 'Algo ha fallado. Inténtalo de nuevo.'

export class ErrorApp extends Error {
  codigo: string
  mensaje: string
  detalle?: string

  constructor(codigo: string, detalle?: string) {
    super(mensajeDe(codigo))
    this.name = 'ErrorApp'
    this.codigo = codigo
    this.mensaje = mensajeDe(codigo)
    this.detalle = detalle
  }
}
