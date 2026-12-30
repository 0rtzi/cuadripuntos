<script lang="ts">
  import { colorDeTexto } from '../lib/color'
  import type { Persona } from '../lib/tipos'

  let { persona, elegida = false }: { persona: Persona; elegida?: boolean } = $props()
</script>

<span class={['cuadro', 'titular', { elegida }]} style:background={persona.color} style:color={colorDeTexto(persona.color)}>
  <span aria-hidden="true">{persona.inicial}</span>
  <span class="oculto">{persona.nombre}{elegida ? ', elegida' : ''}</span>
  {#if elegida}<span class="marca-elegida" aria-hidden="true">✓</span>{/if}
</span>

<style>
  .cuadro {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 56px;
    height: 56px;
    font-size: 1.125rem;
  }

  .elegida {
    position: relative;
    box-shadow:
      inset 0 0 0 3px var(--tinta),
      inset 0 0 0 5px var(--blanco);
  }

  .marca-elegida {
    position: absolute;
    right: 0;
    bottom: 0;
    padding: 0 4px;
    background: var(--tinta);
    color: var(--blanco);
    font-size: 0.75rem;
  }
</style>
