function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const canal = parseInt(hex.slice(i, i + 2), 16) / 255
    return canal <= 0.04045 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contraste = (a: string, b: string) => {
  const [claro, oscuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x)
  return (claro + 0.05) / (oscuro + 0.05)
}

/** Si la inicial de una persona llega al contraste mínimo de texto sobre ese color. */
export const seLee = (fondo: string): boolean =>
  Math.max(contraste(fondo, '#17161f'), contraste(fondo, '#ffffff')) >= 4.5

/** Tinta o blanco, lo que mejor se lea sobre el color de una persona (#rrggbb). */
export const colorDeTexto = (fondo: string): 'var(--tinta)' | 'var(--blanco)' =>
  contraste(fondo, '#17161f') >= contraste(fondo, '#ffffff') ? 'var(--tinta)' : 'var(--blanco)'
