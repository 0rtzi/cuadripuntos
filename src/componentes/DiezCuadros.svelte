<!-- El reparto por categorías en diez cuadros. La lista de debajo dice lo mismo con palabras y en el mismo orden. -->
<script lang="ts">
  import { categoria } from '../lib/categorias'
  import type { Categoria } from '../lib/tipos'

  let { reparto }: { reparto: { categoria: Categoria; decimos: number }[] } = $props()

  const partes = $derived(reparto.map((r) => ({ ...categoria(r.categoria), decimos: r.decimos })))
</script>

<div class="cuadros" aria-hidden="true">
  {#each partes as parte (parte.id)}
    {#each { length: parte.decimos }, i}
      <span class={{ primero: i === 0 }} style:background={parte.color}></span>
    {/each}
  {/each}
</div>
<ul aria-label="De dónde salen tus puntos">
  {#each partes as parte (parte.id)}
    <li>
      <span class="muestra" style:background={parte.color}></span>
      {parte.nombre} <strong>{parte.decimos * 10}&nbsp;%</strong>
    </li>
  {/each}
</ul>

<style>
  .cuadros {
    display: grid;
    grid-template-columns: repeat(10, minmax(0, 1fr));
    border-block: 2px solid var(--tinta);
  }

  .cuadros span {
    display: grid;
    place-items: center;
    aspect-ratio: 1;
  }

  /* Algunos colores se parecen: una línea separa cada categoría de la anterior. */
  .cuadros .primero:not(:first-child) {
    border-left: 2px solid var(--tinta);
  }

  .cuadros span::after {
    width: 36%;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--tinta);
    content: '';
  }

  ul {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(9em, 100%), 1fr));
    gap: 4px 24px;
    margin: 0;
    padding: 16px 16px 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  strong {
    margin-left: auto;
  }

  .muestra {
    flex: none;
    width: 16px;
    height: 16px;
    border: 2px solid var(--tinta);
  }
</style>
