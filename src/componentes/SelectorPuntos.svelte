<!-- Puntos del 1 al 10, con un botón para cada número: sirve igual con el dedo y con las flechas. -->
<script lang="ts">
  let { valor = $bindable(null) }: { valor?: number | null } = $props()
  const id = $props.id()
</script>

<fieldset class="opciones-marcables">
  <legend>Puntos</legend>
  <div class="numeros">
    {#each { length: 10 }, i}
      <label class="marcable numero">
        <input type="radio" class="oculto" name="{id}-puntos" required value={i + 1} bind:group={valor} />
        <span>{i + 1}</span>
      </label>
    {/each}
  </div>
</fieldset>

<style>
  /* Dos filas de cinco: caben en 320 px. Con letra grande siguen siendo cinco. */
  .numeros {
    display: grid;
    grid-template-columns: repeat(5, minmax(44px, 1fr));
    max-width: 20rem;
    padding: 2px 2px 0 0;
  }

  .numero {
    justify-content: center;
    padding: 0;
    /* Pegados: las líneas vecinas se montan para que midan 2 px, no 4. */
    margin: -2px -2px 0 0;
  }
</style>
