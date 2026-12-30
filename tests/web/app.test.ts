import { render, screen } from '@testing-library/svelte'
import { expect, test } from 'vitest'
import App from '../../src/App.svelte'

test('muestra el nombre de la web', () => {
  render(App)
  expect(screen.getByText('Cuadripuntos')).toBeInTheDocument()
})
