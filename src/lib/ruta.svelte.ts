// Rutas tras la almohadilla, que funcionan en GitHub Pages sin servidor.
export const RUTAS = {
  '#/': 'Inicio',
  '#/registrar': 'Registrar',
  '#/mis-registros': 'Lo que has apuntado',
  '#/actividades': 'Actividades',
  '#/proponer': 'Proponer actividad',
  '#/temporadas': 'Temporadas',
  '#/cuenta': 'Tu cuenta',
  '#/administracion': 'Administración',
} as const

export type Ruta = keyof typeof RUTAS

// Lo que va tras «?» son datos para la pantalla, no otra pantalla.
function leer(): { actual: Ruta; consulta: string } {
  const [camino, consulta = ''] = location.hash.split('?')
  return { actual: Object.hasOwn(RUTAS, camino) ? (camino as Ruta) : '#/', consulta }
}

export const ruta = $state(leer())

addEventListener('hashchange', () => {
  Object.assign(ruta, leer())
})

export function ir(destino: string): void {
  location.hash = destino
  // El evento «hashchange» llega más tarde; la pantalla cambia ya.
  Object.assign(ruta, leer())
}
