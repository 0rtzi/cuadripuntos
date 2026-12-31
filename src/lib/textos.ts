const lista = new Intl.ListFormat('es')

/** «Beñat, Carla e Iker». */
export const enumerar = (nombres: string[]): string => lista.format(nombres)

export const conMayuscula = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1)

/** Para buscar: «Pádel», «padel » y «PADEL» son lo mismo. */
export const sinTildes = (texto: string): string =>
  texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
