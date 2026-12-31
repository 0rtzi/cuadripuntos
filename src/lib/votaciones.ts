// Cómo se cuenta una votación. Lo comparten Actividades e Inicio.
import { TIPOS, categoria, enPuntos } from './categorias'
import { plazo } from './fechas'
import type { Resultado, Votacion } from './tipos'

export const OPCIONES_DE_VOTO = [
  { texto: 'Sí', valor: true },
  { texto: 'No', valor: false },
]

export function pregunta(v: Votacion) {
  if (v.tipo === 'alta') return `¿Añadimos ${v.nombre}?`
  if (v.tipo === 'cambio') return `¿Cambiamos ${v.nombre} a ${enPuntos(v.puntos!)}?`
  return `¿Retiramos ${v.nombre}?`
}

export function detalle(v: Votacion, hoy: string) {
  const tipo = TIPOS.find((t) => t.id === v.tipo_actividad)!.nombre.toLowerCase()
  const que = {
    alta: `${categoria(v.categoria).nombre}, ${tipo}, ${enPuntos(v.puntos!)}.`,
    cambio: `Pasaría de ${v.puntos_antes} a ${enPuntos(v.puntos!)}.`,
    retirada: 'Dejaría de poder registrarse.',
  }[v.tipo]
  const cuando = v.tipo === 'alta' ? '' : ' Se aplicaría desde el 1 de enero siguiente al cierre de la votación.'
  const quien = v.es_mia ? 'La propones tú.' : `La propone ${v.autor}.`
  const ultima =
    v.mi_voto === null && v.han_votado === v.activas - 1
      ? ' Eres la última persona en votar: al responder se cierra.'
      : ''
  return `${que}${cuando} ${quien} Han votado ${v.han_votado} de ${v.activas}. ${plazo(v.vence_en, hoy)}${ultima}`
}

/** Para una que alguien ha retirado: no llegó a tener resultado. */
export const retirada = (v: Votacion) =>
  `${v.es_mia ? 'Ya habías retirado' : 'Quien la propuso ha retirado'} «${v.nombre}».`

/** Lo que se cerró antes de abrirse esta es de otra vez que se propuso lo mismo. */
const resultadoDe = (v: Votacion, ultimas: Resultado[]) =>
  ultimas.find((u) => u.nombre === v.nombre && u.tipo === v.tipo && Date.parse(u.cerrada_el) >= Date.parse(v.creada_en))

/** Para una que se ha cerrado: la entrada y, si se sabe, cómo ha quedado. */
export function cerrada(v: Votacion, ultimas: Resultado[], entrada: string) {
  const r = resultadoDe(v, ultimas)
  if (!r) return entrada
  return `${entrada} «${r.nombre}»: ${r.aprobada ? 'aprobada' : 'rechazada'}, ${r.si} sí y ${r.no} no.`
}

/** Para una que ya no está entre las abiertas, sin saber por qué: sin resultado, es que la han retirado. */
export const desenlace = (v: Votacion, ultimas: Resultado[]) =>
  resultadoDe(v, ultimas) ? cerrada(v, ultimas, 'Se ha cerrado la votación.') : retirada(v)
