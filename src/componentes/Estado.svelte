<script lang="ts">
  let {
    cargando,
    error,
    reintentar,
  }: { cargando: boolean; error: string | null; reintentar: () => void } = $props()
</script>

{#if cargando}
  <p class="estado" role="status">Cargando…</p>
{:else if error}
  <div class="estado">
    <p role="alert">{error}</p>
    <button type="button" class="boton" onclick={reintentar}>Reintentar</button>
  </div>
{/if}

<style>
  .estado {
    display: grid;
    justify-items: start;
    gap: 16px;
    padding: 32px 16px;
  }
</style>
