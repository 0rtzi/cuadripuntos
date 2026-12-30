<!-- El año en doce cuadros, con un punto por mes. De un mes sin punto no se dice nada: puede que aún no haya llegado. -->
<script lang="ts">
  import { nombreDelMes } from '../lib/fechas'

  let { meses, mejor }: { /** De 0 a 4, de enero a diciembre. */ meses: number[]; /** De 1 a 12. */ mejor: number } =
    $props()

  const TAMANOS = ['', 'punto pequeño', 'punto mediano', 'punto grande', 'punto muy grande']
  const cuadros = $derived(
    meses.map((tamano, i) => {
      const nombre = nombreDelMes(`2027-${String(i + 1).padStart(2, '0')}-01`)
      const esMejor = i + 1 === mejor
      const que = esMejor ? 'tu mejor mes' : TAMANOS[tamano]
      return { nombre, tamano, esMejor, texto: que ? `${nombre}, ${que}` : nombre }
    }),
  )
</script>

<ul aria-label="Tu año, mes a mes">
  {#each cuadros as c (c.nombre)}
    <li>
      <span class="letra" aria-hidden="true">{c.nombre[0]}</span>
      {#if c.tamano > 0}<span class={['punto', `t${c.tamano}`, { mejor: c.esMejor }]}></span>{/if}
      <span class="oculto">{c.texto}</span>
    </li>
  {/each}
</ul>

<style>
  ul {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    margin: 0;
    padding: 0;
    border-top: 2px solid var(--tinta);
    background: var(--sol);
    list-style: none;
  }

  li {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    border-right: 2px solid var(--tinta);
    border-bottom: 2px solid var(--tinta);
  }

  li:nth-child(6n) {
    border-right: 0;
  }

  .letra {
    position: absolute;
    top: 2px;
    left: 4px;
    font-size: min(0.75rem, 4vw);
    font-weight: 700;
    line-height: 1.25;
  }

  .punto {
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--tinta);
  }

  .t1 {
    width: 24%;
  }

  .t2 {
    width: 38%;
  }

  .t3 {
    width: 52%;
  }

  .t4 {
    width: 66%;
  }

  .mejor {
    border: 2px solid var(--tinta);
    background: var(--tomate);
  }
</style>
