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
  ['DATOS_NO_VALIDOS', 'Revisa los datos: falta algo, sobra texto o hay un carácter que no vale.'],
  ['USUARIO_OCUPADO', 'Ese usuario ya existe. Elige otro.'],
  ['COLOR_OCUPADO', 'Ese color ya lo tiene otra persona. Elige otro.'],
  ['COLOR_ILEGIBLE', 'Sobre ese color no se lee bien la inicial. Elige uno más claro o más oscuro.'],
  ['NO_A_TI', 'No puedes bloquearte a ti.'],
  ['NO_EXISTE', 'Eso ya no existe. Puede que alguien lo haya quitado: recarga la página.'],
  ['YA_TIENE_ACCESO', 'Esa persona ya tiene cuenta. Cambia su contraseña.'],
  ['CUENTA_A_MEDIAS', 'Ese usuario tiene una cuenta a medias y no se ha podido limpiar. Vuelve a intentarlo en un momento.'],
  ['SIN_CUENTA', 'Esa persona no tiene cuenta. Primero dale acceso.'],
  ['NOMBRE_REPETIDO', 'Ya existe una actividad con ese nombre. Elige otro.'],
  ['PUNTOS_NO_VALIDOS', 'Elige un número de puntos del 1 al 10.'],
  ['PUNTOS_IGUALES', 'A partir de enero ya vale eso. Elige otro número.'],
  ['NO_DISPONIBLE', 'Esa actividad está retirada o se va a retirar. Elige otra.'],
  ['YA_HAY_PROPUESTA', 'Ya hay una votación abierta sobre esa actividad. Espera a que se cierre.'],
  ['NO_ES_TUYA', 'Eso solo puede hacerlo quien lo creó.'],
  ['VOTACION_CERRADA', 'Esa votación ya se ha cerrado. Mira cómo ha quedado en «Últimas votaciones».'],
  ['FECHA_NO_VALIDA', 'Ese día no vale: la primera temporada empieza el 1 de enero de 2027. Elige otro.'],
  ['FECHA_FUTURA', 'Ese día aún no ha llegado. Elige hoy o uno anterior.'],
  ['ANIO_CERRADO', 'Ese año ya está destapado y no admite cambios. Solo se puede apuntar en el año en curso.'],
  ['ANTES_DE_APROBARSE', 'Ese día la actividad aún no estaba aprobada. Elige un día posterior u otra actividad.'],
  ['FALTA_GENTE', 'Esta actividad se hace con alguien más. Elige con quién ha sido.'],
  ['PERSONA_NO_VALIDA', 'Alguien de quienes has elegido ya no está en el grupo. Revisa con quién fue.'],
  ['YA_CUENTA', 'Ya tienes esa actividad apuntada ese día, y solo cuenta una vez. Búscala en «Lo que has apuntado».'],
  ['YA_PENDIENTE', 'Alguien ya lo apuntó contigo y espera tu respuesta. Contesta en «Lo que has apuntado».'],
  ['YA_CONFIRMADO', 'Alguien ya lo ha confirmado, así que no se puede cambiar ni borrar. En «Lo que has apuntado» puedes añadir a alguien o decir que no estuviste.'],
  ['NO_PARTICIPAS', 'Ese registro ya no está, o ya no estás en él: puede que quien lo apuntó lo haya borrado o cambiado.'],
  ['HA_CAMBIADO', 'La actividad o el día ha cambiado desde que lo abriste. Mira cómo ha quedado y vuelve a contestar.'],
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
