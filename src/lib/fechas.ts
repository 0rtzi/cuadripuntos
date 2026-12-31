import { conMayuscula } from './textos'

// Todas las fechas se miran en hora de Madrid, y «hoy» es siempre el que dice el servidor, no el del móvil.
const enMadrid = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** El día (AAAA-MM-DD) que era en Madrid en ese momento. */
export const diaEnMadrid = (momento: string): string => enMadrid.format(new Date(momento))

/**
 * Cuánto le queda a algo que vence en `vence`, contando días de calendario desde `hoy` (AAAA-MM-DD). Del servidor no
 * llega la hora, así que el último día y la víspera se dicen con palabras y no con un número de horas.
 */
export function plazo(vence: string, hoy: string): string {
  const dias = Math.round((Date.parse(diaEnMadrid(vence)) - Date.parse(hoy)) / 86_400_000)
  if (dias <= 0) return 'Queda menos de un día.'
  return dias === 1 ? 'Se cierra mañana.' : `Quedan ${dias} días.`
}

// Las fechas sueltas (AAAA-MM-DD) se tratan en UTC de principio a fin: así la zona del móvil no las mueve de día.
const conPalabras = new Intl.DateTimeFormat('es', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
const soloMes = new Intl.DateTimeFormat('es', { timeZone: 'UTC', month: 'long' })

/** «sábado 12 de junio». */
export const fechaLarga = (dia: string): string => conPalabras.format(new Date(dia)).replace(',', '')

export const ayer = (hoy: string): string => new Date(Date.parse(hoy) - 86_400_000).toISOString().slice(0, 10)

export const anioDe = (dia: string): number => Number(dia.slice(0, 4))

/** «Junio», para los títulos. */
export const nombreDelMes = (dia: string): string => conMayuscula(soloMes.format(new Date(dia)))
