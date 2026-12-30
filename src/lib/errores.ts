// Los códigos que llegan del servidor o del navegador, en castellano.
const MENSAJES = new Map([
  ['SIN_ACCESO', 'Tu sesión se ha cerrado. Vuelve a entrar.'],
  ['SOLO_ADMIN', 'Esto solo puede hacerlo quien administra.'],
  ['SIN_CONEXION', 'No hay conexión. Lo que has escrito sigue aquí.'],
  ['CREDENCIALES', 'El usuario o la contraseña no coinciden.'],
  ['CONTRASENA_ACTUAL', 'La contraseña actual no coincide.'],
  ['CONTRASENA_CORTA', 'La contraseña nueva necesita al menos 8 caracteres.'],
  ['CONTRASENA_IGUAL', 'La contraseña nueva tiene que ser distinta de la actual.'],
  ['CONTRASENA_DEBIL', 'Esa contraseña es demasiado fácil. Prueba con otra más larga.'],
  ['DATOS_NO_VALIDOS', 'Revisa los datos: usuario de 2 a 20 letras sin tildes, números o guiones; nombre; inicial de una sola letra y color.'],
  ['USUARIO_OCUPADO', 'Ese usuario ya existe. Elige otro.'],
  ['COLOR_OCUPADO', 'Ese color ya lo tiene otra persona. Elige otro.'],
  ['COLOR_ILEGIBLE', 'Sobre ese color no se lee bien la inicial. Elige uno más claro o más oscuro.'],
  ['NO_A_TI', 'No puedes bloquearte a ti.'],
  ['NO_EXISTE', 'Esa persona ya no está en la lista.'],
  ['YA_TIENE_ACCESO', 'Esa persona ya tiene cuenta. Cambia su contraseña.'],
  ['CUENTA_A_MEDIAS', 'Ese usuario tiene una cuenta a medias y no se ha podido limpiar. Vuelve a intentarlo en un momento.'],
  ['SIN_CUENTA', 'Esa persona no tiene cuenta. Primero dale acceso.'],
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
