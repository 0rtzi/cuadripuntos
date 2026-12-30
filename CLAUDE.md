# Cuadripuntos: contexto del proyecto

Web privada para una cuadrilla de amigos. Cada uno gana puntos haciendo actividades durante un año; el
marcador permanece oculto y se descubre al terminar la temporada.

**Estado (2026-12-30):** diseño aprobado y plan de construcción escrito, pendiente de que el usuario lo revise. No hay
código ni proyecto de Supabase vinculado.
**Diseño completo:** `docs/superpowers/specs/2026-12-30-cuadripuntos-design.md`. Manda sobre este archivo en reglas,
pantallas y seguridad.
**Idioma:** interfaz, documentación y conversación en español.

> El repositorio es **público**. No escribir aquí ni en ningún archivo versionado nombres, correos,
> teléfonos o contraseñas de los miembros, ni claves secretas. Esos datos viven solo en Supabase.

## Requisitos decididos

- **Actividades:** se añaden por votación del grupo. Quien propone fija los puntos y el resto vota sí o no al
  conjunto.
- **Actividades repetibles:** la actividad queda en un catálogo (p. ej. «Tenis») y se registra cada vez que se hace.
  Cada repetición vale siempre los mismos puntos.
- **Acceso:** id de usuario y contraseña. Sin registro público.
- **Usuarios:** lista fija. Solo el administrador decide quién puede iniciar sesión.
- **Panel personal:** cada usuario ve estadísticas derivadas de los puntos. Los puntos en sí no se muestran
  hasta que acaba el año. Durante el año solo ve **pistas sobre sí mismo**, sin totales («el 40 % de tus puntos
  viene del deporte», «tu mejor mes fue marzo»). Nada sobre los demás ni sobre su posición. Se acepta que cada uno
  pueda calcular su propio total a mano.
- **Quedadas:** si una persona registra que ha quedado con otra, esa otra debe confirmarlo desde la web.
- **Qué se confirma:** solo las actividades compartidas. Las individuales puntúan al momento, por confianza.
- **Temporada:** año natural, del 1 de enero al 31 de diciembre; la primera es 2027. Al acabar,
  los datos se conservan en una sección de temporadas anteriores visible para todo el grupo, y el contador vuelve
  a 0.
- **Notificaciones: aplazadas.** Fuera de la primera versión por decisión del usuario; la idea original era correo o
  mensajería. Mientras tanto, lo pendiente se ve al entrar en la web.
- **Grupo:** 8 personas.
- **Tono:** juguetón y divertido, pero no infantil.
- **Estilo: «Cuadros y puntos».** Ver «Dirección visual».
- **Dispositivos:** ordenador y móvil.
- **Infraestructura:** datos en Supabase, web con Svelte y Vite publicada en GitHub Pages.

## Restricciones que condicionan el diseño

- **GitHub Pages solo sirve archivos estáticos.** No hay servidor propio: lo que requiera secretos (avisos, alta y
  bloqueo de usuarios) va en Edge Functions de Supabase.
- **Ocultar los puntos en la interfaz no basta.** El navegador habla directamente con Supabase, así que los puntos
  deben estar protegidos en la base de datos (RLS y funciones) hasta el cierre. Cuidado con las fugas indirectas:
  quien ve las actividades de alguien y el valor de cada una puede calcular su total.
- **Supabase Auth identifica por correo o teléfono, no por id de usuario.** Hay que traducir el id a un correo sin
  exponer el correo real.
- **El plan gratuito de Supabase pausa proyectos** con poca actividad durante 7 días y no ofrece copias de seguridad
  descargables. Hay que prever ambas cosas, porque el histórico debe durar años.
  Fuente: https://supabase.com/docs/guides/platform/free-project-pausing
- **Canales de aviso, para cuando se retomen (consultado en diciembre de 2026):**
  - Correo: hace falta un servicio de envío. Resend (gratis hasta 100 al día y 3.000 al mes) exige verificar un
    dominio propio para escribir a otras personas. https://resend.com/docs/knowledge-base/403-error-resend-dev-domain
  - WhatsApp: plataforma de empresa de Meta, con cuenta de empresa, número registrado, plantillas y tarifas propias.
    https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started
  - Telegram: un bot solo puede escribir a quien lo haya iniciado antes. https://core.telegram.org/bots/features

## Siguiente paso

Que el usuario revise el plan y elija cómo ejecutarlo: `docs/superpowers/plans/2026-12-30-cuadripuntos-primera-version.md`
(fases 1 a 4 del diseño). La fase 5, clasificación y destape, necesita su propio plan antes del 6 de enero de 2028.
El equipo del usuario no tiene Node instalado (comprobado en diciembre de 2026); el plan pide Node 24.15 o posterior.

## Dirección visual: «Cuadros y puntos»

El nombre convertido en dibujo: cuadrados, puntos y color a lo grande. Boceto de referencia, solo en local y fuera de
git: `.superpowers/bocetos/estilo-v1.html`, opción C.

- **Forma:** bloques de color a sangre, pegados entre sí, esquinas rectas y líneas de 2 px. Los círculos se reservan
  para los puntos.
- **Tipografía:** Dela Gothic One para titulares y cifras grandes; Onest para el resto.
- **Color:** tinta `#17161f`, blanco, tomate `#ff5a38`, azul `#2b48e0`, sol `#ffc72e`, menta `#1fae7c`, rosa
  `#ffb0cf`, cielo `#9fd4ff`. Azul para «Registrar»; tinta para el botón principal de cada tarjeta. Sobre los demás
  colores, texto en tinta.
- **Recursos propios:** cuenta atrás gigante, un color por persona, el año como tablero de 12 cuadros con un punto por
  mes, y diez cuadros para repartir porcentajes.
- **Tono:** el humor va en los textos, breves y claros.

## Criterios de interfaz

- Diseñar primero para móvil y ampliar a ordenador. Zonas táctiles de 44 px; nada esencial solo al pasar el ratón.
- Jerarquía primero en grises; el color al final y con una sola función por color.
- Escala de espaciado 4/8/16/24/32/48/64. Contraste mínimo 4,5:1 en texto.
- Etiquetas claras antes que ingeniosas; iconos siempre con texto. Un solo botón principal por pantalla.
- Todo estado (pendiente, confirmado, rechazado) se distingue por palabra o icono, además del color.
- Poder deshacer antes que pedir «¿seguro?». Errores: qué pasa y cómo arreglarlo.

## Forma de trabajo

1. `superpowers:brainstorming`: cerrar decisiones, elegir enfoque y escribir el diseño en `docs/superpowers/specs/`.
2. Con el diseño aprobado, `superpowers:writing-plans`. **No escribir código antes de esa aprobación.**
3. Skills de `ux-design` según la fase:
   - Flujos y navegación: `ux-heuristics`
   - Avisos y motivación: `hooked-ux`
   - Aspecto: `refactoring-ui`, `web-typography`
   - Respuesta de los controles: `microinteractions`
   - Gráficas del panel: `dataviz`
