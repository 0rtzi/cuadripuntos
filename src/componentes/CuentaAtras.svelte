<!-- Los días que faltan para el destape, a lo grande. -->
<script lang="ts">
  let { dias, anio = null }: { dias: number; /** De qué año, si no es evidente. */ anio?: number | null } = $props()
</script>

<p class="bloque">
  <span class="numero titular">{dias}</span>
  <span class="que">{dias === 1 ? 'día' : 'días'} para destapar el marcador{anio ? ` de ${anio}` : ''}</span>
</p>

<style>
  .bloque {
    display: grid;
    gap: 8px;
    padding: 24px 16px;
    background: var(--tomate);
  }

  /* Con el texto al 200 %, tres cifras siguen cabiendo en 320 px. */
  .numero {
    font-size: min(8rem, 36vw);
    line-height: 1;
    letter-spacing: -0.03em;
  }

  .que {
    max-width: 13em;
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.25;
  }
</style>
