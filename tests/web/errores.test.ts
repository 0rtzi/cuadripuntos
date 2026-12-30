import { expect, test } from 'vitest'
import { mensajeDe } from '../../src/lib/errores'

test('un código desconocido da un mensaje útil', () => {
  expect(mensajeDe('XYZ')).toBe('Algo ha fallado. Inténtalo de nuevo.')
  expect(mensajeDe('toString')).toBe('Algo ha fallado. Inténtalo de nuevo.')
})

test('los códigos conocidos tienen su texto', () => {
  expect(mensajeDe('SIN_ACCESO')).toBe('Tu sesión se ha cerrado. Vuelve a entrar.')
  expect(mensajeDe('SIN_CONEXION')).toBe('No hay conexión. Lo que has escrito sigue aquí.')
})
