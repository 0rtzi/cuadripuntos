import { render, screen } from '@testing-library/svelte'
import { tick } from 'svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import Marco from '../../src/componentes/Marco.svelte'
import { ir, ruta } from '../../src/lib/ruta.svelte'
import { sesion } from '../../src/lib/sesion.svelte'
import { PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

beforeEach(() => {
  sesion.perfil = PERFIL
  ir('#/')
})

test('la barra marca la sección actual y cuenta los pendientes', () => {
  render(Marco, { pendientes: 2 })
  expect(screen.getByRole('link', { name: /Inicio.*2 pendientes/ })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('link', { name: 'Actividades' })).not.toHaveAttribute('aria-current')
})

test('con un solo pendiente lo dice en singular, y sin ninguno no dice nada', () => {
  const { unmount } = render(Marco, { pendientes: 1 })
  expect(screen.getByRole('link', { name: /Inicio.*1 pendiente$/ })).toBeInTheDocument()
  unmount()
  render(Marco, { pendientes: 0 })
  expect(screen.getByRole('link', { name: 'Inicio' })).toBeInTheDocument()
})

test('la marca sigue a la ruta', async () => {
  render(Marco, { pendientes: 0 })
  ir('#/temporadas')
  await tick()
  expect(screen.getByRole('link', { name: 'Temporadas' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current')
})

test('una dirección desconocida es Inicio y lo que va tras «?» no cambia la pantalla', () => {
  ir('#/no-existe')
  expect(ruta.actual).toBe('#/')
  ir('#/registrar?actividad=7')
  expect(ruta.actual).toBe('#/registrar')
  expect(location.hash).toBe('#/registrar?actividad=7')
})
