<script lang="ts">
  import { onMount } from 'svelte'
  import Estado from './componentes/Estado.svelte'
  import Marco from './componentes/Marco.svelte'
  import { porResponder, recontar } from './lib/pendientes.svelte'
  import { RUTAS, ruta } from './lib/ruta.svelte'
  import { iniciar, sesion, vigilar } from './lib/sesion.svelte'
  import { configurado } from './lib/supabase'
  import { mensajeDe } from './lib/errores'
  import Actividades from './pantallas/Actividades.svelte'
  import Administracion from './pantallas/Administracion.svelte'
  import Cuenta from './pantallas/Cuenta.svelte'
  import Entrar from './pantallas/Entrar.svelte'
  import Inicio from './pantallas/Inicio.svelte'
  import MisRegistros from './pantallas/MisRegistros.svelte'
  import Proponer from './pantallas/Proponer.svelte'
  import Registrar from './pantallas/Registrar.svelte'
  import Temporadas from './pantallas/Temporadas.svelte'

  onMount(() => {
    if (!configurado) return
    const dejarDeVigilar = vigilar()
    void iniciar()
    return dejarDeVigilar
  })

  // El número de pendientes se pide al entrar y al cambiar de pantalla. Inicio lo pone al día con sus propios datos.
  const dentro = $derived(sesion.perfil !== null)
  const fueraDeInicio = $derived(dentro && ruta.actual !== '#/' ? ruta.actual : null)
  $effect(() => {
    if (fueraDeInicio) void recontar()
  })

  function alVolver() {
    if (document.visibilityState === 'visible' && fueraDeInicio) void recontar()
  }
</script>

<svelte:document onvisibilitychange={alVolver} />

{#if !configurado}
  <main class="previo">
    <h1 class="titular">Cuadripuntos</h1>
    <p role="alert">
      Falta configurar la conexión con Supabase. Rellena VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY en
      .env.local (ver README) y vuelve a arrancar la web.
    </p>
  </main>
{:else if sesion.cargando || sesion.error}
  <main class="previo">
    <h1 class="titular">Cuadripuntos</h1>
    <Estado cargando={sesion.cargando} error={sesion.error} reintentar={iniciar} />
  </main>
{:else if !sesion.perfil}
  <Entrar />
{:else}
  <Marco pendientes={porResponder.numero ?? 0}>
    {#if ruta.actual === '#/'}
      <Inicio />
    {:else if ruta.actual === '#/temporadas'}
      <Temporadas />
    {:else if ruta.actual === '#/cuenta'}
      <Cuenta />
    {:else if ruta.actual === '#/actividades'}
      <Actividades />
    {:else if ruta.actual === '#/proponer'}
      <Proponer />
    {:else if ruta.actual === '#/registrar'}
      <!-- De editar un registro a apuntar otro se empieza de cero; con lo demás, lo que haya a medias se queda. -->
      {#key new URLSearchParams(ruta.consulta).get('editar')}<Registrar />{/key}
    {:else if ruta.actual === '#/mis-registros'}
      <MisRegistros />
    {:else if ruta.actual === '#/administracion' && sesion.perfil.admin}
      <Administracion />
    {:else}
      <div class="sin-permiso">
        <h1 class="titular">{RUTAS['#/administracion']}</h1>
        <p>{mensajeDe('SOLO_ADMIN')}</p>
      </div>
    {/if}
  </Marco>
{/if}

<style>
  .previo {
    padding: 16px;
    overflow-wrap: anywhere;
  }

  /* Con el texto al 200 % no parte las palabras largas en 320 px. */
  h1 {
    font-size: min(1.375rem, 8vw);
  }

  .previo :global(.estado) {
    padding-inline: 0;
  }

  .sin-permiso {
    display: grid;
    gap: 16px;
    padding: 32px 16px;
  }
</style>
