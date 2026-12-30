<script lang="ts">
  import { onMount } from 'svelte'
  import Estado from './componentes/Estado.svelte'
  import Marco from './componentes/Marco.svelte'
  import { RUTAS, ruta } from './lib/ruta.svelte'
  import { iniciar, sesion, vigilar } from './lib/sesion.svelte'
  import { configurado } from './lib/supabase'
  import { mensajeDe } from './lib/errores'
  import Actividades from './pantallas/Actividades.svelte'
  import Administracion from './pantallas/Administracion.svelte'
  import Cuenta from './pantallas/Cuenta.svelte'
  import Entrar from './pantallas/Entrar.svelte'
  import MisRegistros from './pantallas/MisRegistros.svelte'
  import Proponer from './pantallas/Proponer.svelte'
  import Registrar from './pantallas/Registrar.svelte'

  onMount(() => {
    if (!configurado) return
    const dejarDeVigilar = vigilar()
    void iniciar()
    return dejarDeVigilar
  })
</script>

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
  <!-- La tarea 9 pondrá el número real de pendientes. -->
  <Marco pendientes={0}>
    {#if ruta.actual === '#/cuenta'}
      <Cuenta />
    {:else if ruta.actual === '#/actividades'}
      <Actividades />
    {:else if ruta.actual === '#/proponer'}
      <Proponer />
    {:else if ruta.actual === '#/registrar'}
      <!-- De editar un registro a apuntar otro se empieza de cero. -->
      {#key ruta.consulta}<Registrar />{/key}
    {:else if ruta.actual === '#/mis-registros'}
      <MisRegistros />
    {:else if ruta.actual === '#/administracion' && sesion.perfil.admin}
      <Administracion />
    {:else}
      <div class="provisional">
        <h1 class="titular">{RUTAS[ruta.actual]}</h1>
        <p>{ruta.actual === '#/administracion' ? mensajeDe('SOLO_ADMIN') : 'Próximamente'}</p>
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

  .provisional {
    display: grid;
    gap: 16px;
    padding: 32px 16px;
  }
</style>
