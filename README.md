# cuadripuntos
Página web para contar puntos de cuadrilla en diferentes actividades


## Desarrollo

Hace falta Node 24.15 o posterior. `npm install` y después `npm run dev`; `npm run check`, `npm test` y `npm run build`
para comprobar.

El `.npmrc` lleva `bin-links=false` para que se pueda instalar en discos sin enlaces simbólicos (exFAT), así que los
scripts llaman a cada herramienta con `node node_modules/...` y `npx` no funciona.

## Probar en el navegador sin Supabase

`scripts/servidor-local.ts` imita lo justo de Supabase sobre un Postgres en memoria (PGlite) con las migraciones
reales. Es solo para desarrollo: los datos son inventados, se pierden al pararlo y nada de él entra en `dist/`.

1. Crea `.env.local` (git lo ignora) con estos dos valores:

   ```
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=clave-local
   ```

2. En una terminal, `npm run servidor`. Escucha solo en `127.0.0.1:54321`.
3. En otra, `npm run dev` y abre la dirección que indique.

Personas inventadas: `ana` (administra), `benat`, `carla`, `dani`, `eva`, `iker`, `jon` y `maite`. Todas entran con la
contraseña de desarrollo `cuadros-y-puntos`. El mismo servidor imita la Edge
Function `admin-usuarios` con su lógica de verdad, así que Administración funciona en local.

Para fijar la fecha del servidor: `CUADRIPUNTOS_AHORA=2028-01-03T12:00:00+01:00 npm run servidor`.

Para usar un proyecto de Supabase de verdad, pon sus valores en `.env.local` (ver `.env.example`).
