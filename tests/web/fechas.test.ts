import { expect, test } from 'vitest'
import { anioDe, ayer, fechaLarga, nombreDelMes } from '../../src/lib/fechas'
import { enumerar, sinTildes } from '../../src/lib/textos'

test('la fecha se dice con palabras', () => {
  expect(fechaLarga('2027-06-12')).toBe('sábado 12 de junio')
  expect(fechaLarga('2028-01-01')).toBe('sábado 1 de enero')
})

test('ayer cruza meses, años, febreros y cambios de hora', () => {
  expect(ayer('2027-06-14')).toBe('2027-06-13')
  expect(ayer('2028-01-01')).toBe('2027-12-31')
  expect(ayer('2028-03-01')).toBe('2028-02-29')
  expect(ayer('2027-03-29')).toBe('2027-03-28')
})

test('el año y el mes salen de la fecha tal cual', () => {
  expect(anioDe('2027-12-31')).toBe(2027)
  expect(nombreDelMes('2027-12-31')).toBe('Diciembre')
})

test('los nombres se enumeran como se dicen', () => {
  expect(enumerar(['Beñat'])).toBe('Beñat')
  expect(enumerar(['Beñat', 'Carla', 'Iker'])).toBe('Beñat, Carla e Iker')
})

test('buscar no distingue tildes ni mayúsculas', () => {
  expect(sinTildes(' PÁDEL ')).toBe('padel')
})
