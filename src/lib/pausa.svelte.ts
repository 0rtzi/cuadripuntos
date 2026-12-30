import { tick } from 'svelte'

/**
 * Cuando los botones cambian de sitio, lo que se toca justo después iba dirigido a lo que había antes (el segundo toque
 * de un doble toque, por ejemplo). Durante la pausa, las acciones que cambian datos no hacen caso, y sus botones deben
 * enseñarlo con «aria-disabled»: ningún toque se pierde sin que se note.
 */
export function crearPausa(milisegundos = 600) {
  let alcance = $state.raw<'todo' | ReadonlySet<string> | null>(null)
  let reloj: ReturnType<typeof setTimeout> | undefined
  return {
    /** Para esas tarjetas o, sin decir cuáles, para todo. Lo que ya estaba en pausa sigue, y vuelve a contar. */
    empezar(ids?: string[]) {
      if (ids?.length === 0) return
      alcance = !ids || alcance === 'todo' ? 'todo' : new Set([...(alcance ?? []), ...ids])
      clearTimeout(reloj)
      reloj = setTimeout(() => (alcance = null), milisegundos)
    },
    activa: (id?: string) => alcance === 'todo' || (alcance !== null && (id === undefined || alcance.has(id))),
  }
}

/**
 * La pausa de una lista de tarjetas: solo alcanza a aquellas cuyos botones se mueven o cambian. `tarjetas` da, por orden, el
 * id de cada una en la página y lo que decide sus botones; los recuentos y otros textos no van ahí.
 */
export function crearPausaDeLista(tarjetas: () => { id: string; botones: unknown[] }[]) {
  const pausa = crearPausa()
  const huellas = () =>
    new Map(
      tarjetas().map(({ id, botones }, i) => {
        const sitios = [...(document.getElementById(id)?.querySelectorAll('button') ?? [])].map((boton) => {
          const { left, top } = boton.getBoundingClientRect()
          return [Math.round(left), Math.round(top)]
        })
        return [id, JSON.stringify([i, sitios, botones])]
      }),
    )
  const todas = () => tarjetas().map((t) => t.id)
  const despuesDe = (id: string) => todas().slice(todas().indexOf(id) + 1)
  return {
    ...pausa,
    todas,
    despuesDe,
    /** Esa y las de debajo. */
    desde: (id: string) => [id, ...despuesDe(id)],
    /** Hace un cambio y pone en pausa las que con él se hayan movido, además de las que se sabe que lo harán. */
    async cambiar(hacer: () => void, seguras: string[] = []) {
      const antes = huellas()
      hacer()
      pausa.empezar(seguras)
      await tick()
      const ahora = huellas()
      pausa.empezar([...ahora.keys()].filter((id) => antes.get(id) !== ahora.get(id)))
    },
  }
}
