import { generacionActual, llamar } from './api'
import { ErrorApp } from './errores'
import { diaEnMadrid } from './fechas'

/** Lo que devuelve admin_copia. */
export interface Copia {
  version: 1
  creada_en: string
  /** Permite saber, al restaurar, que no falta ni ha cambiado nada. */
  huella: string
  tablas: Record<string, object[]>
}

/**
 * El contenido del archivo: JSON con cada fila en su línea, para poder partirlo entre dos líneas cualesquiera. El «$»
 * va como \u0024, que para JSON es lo mismo: así ningún nombre puede cerrar el texto $copia$ en el que se pega al
 * restaurar y colar órdenes detrás.
 */
export function textoDeCopia({ tablas, ...resto }: Copia): string {
  const listas = Object.entries(tablas).map(
    ([tabla, filas]) => `${JSON.stringify(tabla)}:[\n${filas.map((fila) => JSON.stringify(fila)).join(',\n')}\n]`,
  )
  const texto = `${JSON.stringify(resto).slice(0, -1)},"tablas":{\n${listas.join(',\n')}\n}}\n`
  return texto.replaceAll('$', '\\u0024')
}

const completa = (copia: Copia | null): copia is Copia =>
  copia?.version === 1 &&
  Boolean(copia.huella && copia.tablas) &&
  Object.values(copia.tablas).every(Array.isArray) &&
  // Quien la pide está en ella: vacía no puede ser.
  copia.tablas.persona?.length > 0

/** Prepara la copia y la guarda como archivo, del que devuelve el nombre. Si algo falla, no guarda nada. */
export async function descargarCopia(): Promise<string> {
  const generacion = generacionActual()
  const copia = await llamar<Copia | null>('admin_copia')
  if (generacion !== generacionActual()) throw new ErrorApp('SIN_ACCESO')
  if (!completa(copia)) throw new ErrorApp('DESCONOCIDO')

  const nombre = `cuadripuntos-${diaEnMadrid(copia.creada_en)}.json`
  const direccion = URL.createObjectURL(new Blob([textoDeCopia(copia)], { type: 'application/json' }))
  const enlace = document.createElement('a')
  enlace.href = direccion
  enlace.download = nombre
  document.body.append(enlace)
  enlace.click()
  enlace.remove()
  // La copia deja de estar en memoria, pero no antes de que el navegador la haya guardado.
  setTimeout(() => URL.revokeObjectURL(direccion), 60_000)
  return nombre
}
