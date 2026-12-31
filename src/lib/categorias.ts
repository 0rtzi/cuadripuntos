import type { Categoria, TipoActividad } from './tipos'

/** En el orden en que se enseñan. El color acompaña siempre al nombre, nunca lo sustituye. */
export const CATEGORIAS: { id: Categoria; nombre: string; color: string }[] = [
  { id: 'deporte', nombre: 'Deporte', color: 'var(--tomate)' },
  { id: 'comida', nombre: 'Comida', color: 'var(--rosa)' },
  { id: 'planes', nombre: 'Planes', color: 'var(--menta)' },
  { id: 'viajes', nombre: 'Viajes', color: 'var(--cielo)' },
  { id: 'retos', nombre: 'Retos', color: 'var(--lila)' },
]

export const categoria = (id: Categoria) => CATEGORIAS.find((c) => c.id === id)!

export const TIPOS: { id: TipoActividad; nombre: string; nota: string }[] = [
  { id: 'compartida', nombre: 'Compartida', nota: 'Se hace con alguien más, que lo confirma.' },
  { id: 'individual', nombre: 'Individual', nota: 'La haces por tu cuenta y puntúa al momento.' },
]

export const enPuntos = (puntos: number) => `${puntos} ${puntos === 1 ? 'punto' : 'puntos'}`
