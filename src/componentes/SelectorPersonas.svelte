<!-- Cuadros de color para marcar con quién. -->
<script lang="ts">
  import CuadroPersona from './CuadroPersona.svelte'
  import type { Persona } from '../lib/tipos'

  let { titulo, personas, elegidas = $bindable([]) }: { titulo: string; personas: Persona[]; elegidas?: string[] } =
    $props()
</script>

<fieldset class="opciones-marcables">
  <legend>{titulo}</legend>
  <div class="personas">
    {#each personas as persona (persona.id)}
      <label class="marcable persona">
        <input type="checkbox" class="oculto" value={persona.id} bind:group={elegidas} />
        <!-- El nombre ya va escrito y la casilla ya dice si está marcada. -->
        <span aria-hidden="true"><CuadroPersona {persona} elegida={elegidas.includes(persona.id)} /></span>
        <span class="nombre">{persona.nombre}</span>
      </label>
    {/each}
  </div>
</fieldset>

<style>
  .personas {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
    padding: 2px 2px 0 0;
  }

  .persona {
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    padding: 8px 4px;
    /* Pegados: las líneas vecinas se montan para que midan 2 px, no 4. */
    margin: -2px -2px 0 0;
  }

  .nombre {
    max-width: 100%;
    overflow-wrap: anywhere;
    text-align: center;
  }
</style>
