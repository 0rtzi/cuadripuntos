import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: '/cuadripuntos/',
  plugins: [svelte({ configFile: false })],
  test: {
    passWithNoTests: true,
    projects: [
      {
        extends: true,
        test: { name: 'bd', environment: 'node', include: ['tests/bd/**/*.test.ts'] },
      },
      {
        extends: true,
        plugins: [svelteTesting()],
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['tests/web/**/*.test.ts'],
          setupFiles: ['@testing-library/jest-dom/vitest'],
        },
      },
    ],
  },
})
