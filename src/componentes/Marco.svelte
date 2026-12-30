<script lang="ts">
  import type { Snippet } from 'svelte'
  import { colorDeTexto } from '../lib/color'
  import { ruta, type Ruta } from '../lib/ruta.svelte'
  import { sesion } from '../lib/sesion.svelte'
  import CuadroPersona from './CuadroPersona.svelte'

  let { pendientes, children }: { pendientes: number; children?: Snippet } = $props()

  const SECCIONES: { destino: Ruta; nombre: string; icono: string; dentro?: Ruta[] }[] = [
    { destino: '#/', nombre: 'Inicio', icono: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', dentro: ['#/mis-registros'] },
    { destino: '#/actividades', nombre: 'Actividades', icono: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', dentro: ['#/proponer'] },
    { destino: '#/registrar', nombre: 'Registrar', icono: 'M12 4v16M4 12h16' },
    { destino: '#/temporadas', nombre: 'Temporadas', icono: 'M7 4h10v6a5 5 0 0 1-10 0zM7 6H4c0 4 1 5 3 5M17 6h3c0 4-1 5-3 5M12 15v4M8 20h8' },
  ]
</script>

<div class="marco">
  <header class="cabecera">
    <a class="titular marca" href="#/">Cuadripuntos</a>
    {#if sesion.perfil}
      <a
        class="yo"
        href="#/cuenta"
        aria-label="Tu cuenta"
        aria-current={ruta.actual === '#/cuenta' ? 'page' : undefined}
        style:--foco={colorDeTexto(sesion.perfil.color)}
      >
        <CuadroPersona persona={sesion.perfil} />
      </a>
    {/if}
  </header>

  <main class="contenido">{@render children?.()}</main>

  <nav class="barra" aria-label="Secciones">
    {#each SECCIONES as seccion (seccion.destino)}
      <a
        href={seccion.destino}
        class={{ registrar: seccion.destino === '#/registrar' }}
        aria-current={ruta.actual === seccion.destino
          ? 'page'
          : seccion.dentro?.includes(ruta.actual)
            ? 'true'
            : undefined}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={seccion.icono} /></svg>
        <span>{seccion.nombre}</span>
        <!-- Después del nombre, para que se lea «Inicio, 2 pendientes»; a la vista va sobre el icono. -->
        {#if seccion.destino === '#/' && pendientes > 0}
          <span class="pendientes"
            >{pendientes} <span class="oculto">{pendientes === 1 ? 'pendiente' : 'pendientes'}</span></span
          >
        {/if}
      </a>
    {/each}
  </nav>
</div>

<style>
  .marco {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto 1fr auto;
    grid-template-areas: 'cabecera' 'contenido' 'barra';
    min-height: 100vh;
    min-height: 100dvh;
  }

  .cabecera {
    grid-area: cabecera;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    border-bottom: 2px solid var(--tinta);
  }

  .marca {
    display: flex;
    align-items: center;
    min-width: 0;
    min-height: 56px;
    padding: 0 16px;
    color: inherit;
    /* Con el texto al 200 % crece hasta donde cabe en 320 px: es el logotipo. */
    font-size: min(1.125rem, 8vw);
    text-decoration: none;
  }

  .marca:focus-visible {
    outline-offset: -6px;
  }

  .yo {
    display: flex;
    flex: none;
    text-decoration: none;
  }

  /* Por dentro: el cuadro está pegado al borde de la pantalla. */
  .yo:focus-visible {
    outline-offset: -6px;
  }

  .contenido {
    grid-area: contenido;
    min-width: 0;
  }

  /* Con letra grande las cuatro secciones pasan a dos filas en vez de salirse. */
  .barra {
    grid-area: barra;
    position: sticky;
    bottom: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(5.5em, 1fr));
    border-top: 2px solid var(--tinta);
    background: var(--blanco);
    font-size: 0.75rem;
    line-height: 1.25;
  }

  .barra a {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 0;
    min-height: 64px;
    padding: 8px 0;
    color: inherit;
    font-weight: 500;
    text-align: center;
    text-decoration: none;
  }

  .barra a:focus-visible {
    outline-offset: -8px;
  }

  .barra a[aria-current] {
    box-shadow: inset 0 5px 0 var(--marca, var(--tinta));
    font-weight: 700;
  }

  .barra a.registrar {
    --foco: var(--blanco);
    /* Sobre el azul, la marca de sección actual en tinta casi no se ve. */
    --marca: var(--blanco);
    background: var(--azul);
    color: var(--blanco);
    font-weight: 700;
  }

  svg {
    display: block;
    width: 22px;
    height: 22px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .pendientes {
    position: absolute;
    top: 2px;
    left: calc(50% + 4px);
    display: grid;
    place-items: center;
    min-width: 1.5em;
    height: 1.5em;
    padding: 0 4px;
    border-radius: 0.75em;
    background: var(--tomate);
    color: var(--tinta);
    font-weight: 700;
  }

  @media (min-width: 900px) {
    .marco {
      grid-template-columns: 12rem minmax(0, 1fr);
      grid-template-rows: auto 1fr;
      grid-template-areas: 'cabecera cabecera' 'barra contenido';
    }

    .barra {
      position: static;
      grid-template-columns: minmax(0, 1fr);
      align-content: start;
      border-top: 0;
      border-right: 2px solid var(--tinta);
      font-size: 1rem;
    }

    .barra a {
      flex-direction: row;
      justify-content: flex-start;
      gap: 16px;
      padding: 8px 16px;
      border-bottom: 2px solid var(--tinta);
    }

    .barra a[aria-current] {
      box-shadow: inset 5px 0 0 var(--marca, var(--tinta));
    }

    .pendientes {
      position: static;
      margin-left: auto;
    }
  }
</style>
