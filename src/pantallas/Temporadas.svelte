<script lang="ts">
  import { onMount } from 'svelte'
  import CuentaAtras from '../componentes/CuentaAtras.svelte'
  import Estado from '../componentes/Estado.svelte'
  import { llamar } from '../lib/api'
  import { ErrorApp } from '../lib/errores'
  import type { Temporada } from '../lib/tipos'

  let temporada = $state<Temporada | null>(null)
  let cargando = $state(true)
  let error = $state<string | null>(null)
  let peticiones = 0

  // La cuenta atrás es del primero: del 1 al 5 de enero, el año anterior.
  const tapados = $derived(temporada ? [...new Set([temporada.margen_anio ?? temporada.anio, temporada.anio])] : [])

  async function cargar() {
    const esta = ++peticiones
    cargando = temporada === null
    error = null
    try {
      const nueva = await llamar<Temporada>('estado_temporada')
      if (esta === peticiones) temporada = nueva
    } catch (fallo) {
      if (esta === peticiones) error = (fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO')).mensaje
    } finally {
      if (esta === peticiones) cargando = false
    }
  }

  onMount(() => void cargar())

  function alVolver() {
    if (document.visibilityState === 'visible') void cargar()
  }
</script>

<svelte:document onvisibilitychange={alVolver} />

<div class="temporadas">
  <h1 class="titular">Temporadas</h1>
  <Estado {cargando} {error} reintentar={cargar} />
  {#if temporada}
    <ul>
      {#each tapados as anio, i (anio)}
        <li>
          <h2 class="titular">{anio}</h2>
          {#if i === 0}<CuentaAtras dias={temporada.dias} />{/if}
          <p class="texto">Aquí aparecerá {anio} cuando se destape</p>
        </li>
      {/each}
      {#each temporada.destapados.toReversed() as anio (anio)}
        <li>
          <h2 class="titular">{anio}</h2>
          <p class="texto">Ya está destapado. Esta versión de la web no puede enseñarlo.</p>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .temporadas {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
    max-width: 40rem;
    padding: 24px 0 32px;
  }

  h1 {
    padding: 0 16px;
    font-size: min(1.375rem, 8vw);
  }

  .temporadas > :global(.estado) {
    padding-block: 0;
  }

  ul {
    display: grid;
    gap: 32px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* Tapado: el año, en un bloque de tinta. */
  h2 {
    padding: 16px;
    background: var(--tinta);
    color: var(--blanco);
    font-size: min(2rem, 12vw);
  }

  .texto {
    padding: 16px 16px 0;
  }
</style>
