# cuadripuntos
Página web para contar puntos de cuadrilla en diferentes actividades


## Desarrollo

Hace falta Node 24.15 o posterior. `npm install` y después `npm run dev`; `npm run check`, `npm test` y `npm run build`
para comprobar.

El `.npmrc` lleva `bin-links=false` para que se pueda instalar en discos sin enlaces simbólicos (exFAT), así que los
scripts llaman a cada herramienta con `node node_modules/...` y `npx` no funciona.
