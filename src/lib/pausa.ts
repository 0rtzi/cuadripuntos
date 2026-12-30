/**
 * Cuando los botones cambian de sitio, lo que se toca justo después iba dirigido a lo que había antes (el segundo toque
 * de un doble toque, por ejemplo). Durante la pausa, las acciones que cambian datos no hacen caso.
 */
export function crearPausa(milisegundos = 600) {
  let hasta = 0
  return {
    empezar() {
      hasta = performance.now() + milisegundos
    },
    activa: () => performance.now() < hasta,
  }
}
