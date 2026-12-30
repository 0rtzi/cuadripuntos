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

test.each([
  'FECHA_NO_VALIDA', 'FECHA_FUTURA', 'ANIO_CERRADO', 'ANTES_DE_APROBARSE', 'FALTA_GENTE', 'PERSONA_NO_VALIDA',
  'YA_CUENTA', 'YA_PENDIENTE', 'YA_CONFIRMADO', 'NO_PARTICIPAS', 'HA_CAMBIADO',
])('%s se explica', (codigo) => {
  expect(mensajeDe(codigo)).not.toBe(mensajeDe('XYZ'))
})

test('YA_CUENTA no dice que ya haya puntuado, y señala dónde está', () => {
  expect(mensajeDe('YA_CUENTA')).toContain('«Lo que has apuntado»')
  expect(mensajeDe('YA_CUENTA')).not.toMatch(/punt[uú]/)
})
