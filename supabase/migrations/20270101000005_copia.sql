-- Copia de seguridad y su restauración.
--
-- Secreto: admin_copia() es la única excepción a «nadie ve los registros ajenos antes del destape». La pide el diseño,
-- porque sin copias se podría perder un año entero. Solo es para quien administra, devuelve las tablas tal cual, sin
-- totales ni puntos calculados, y la web avisa antes y no enseña nada de lo que trae.
--
-- Si una migración posterior cambia las tablas, hay que ampliar contenido_de_la_copia() y restaurar(), subir la versión
-- y seguir admitiendo la anterior: las copias viejas pueden ser las únicas que haya. tests/bd/copia.test.ts lo recuerda.

-- Todas las tablas, con todas sus columnas menos la cuenta, que no sirve en otro proyecto. Es una sola consulta, así que
-- es una sola foto aunque alguien esté escribiendo. El orden y la zona horaria son fijos para poder comparar dos copias.
create function privado.contenido_de_la_copia() returns jsonb
language sql stable set search_path = '' set timezone = 'UTC'
as $$
  select jsonb_build_object(
    'persona', (select coalesce(jsonb_agg(to_jsonb(t) - 'auth_id' order by t.id), '[]') from privado.persona t),
    'actividad', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from privado.actividad t),
    'valor', (select coalesce(jsonb_agg(to_jsonb(t) order by t.actividad_id, t.anio), '[]') from privado.valor t),
    'propuesta', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from privado.propuesta t),
    'voto', (select coalesce(jsonb_agg(to_jsonb(t) order by t.propuesta_id, t.persona_id), '[]') from privado.voto t),
    'registro', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from privado.registro t),
    'participacion', (
      select coalesce(jsonb_agg(to_jsonb(t) order by t.registro_id, t.persona_id), '[]') from privado.participacion t
    )
  )
$$;

-- Cambia si cambia cualquier dato. No es un secreto ni una firma: detecta descuidos, como pegar solo una parte.
create function privado.huella(tablas jsonb) returns text
language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(tablas::text, 'UTF8')), 'hex') $$;

create function public.admin_copia() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  tablas jsonb;
begin
  perform privado.exigir_admin();
  tablas := privado.contenido_de_la_copia();
  return jsonb_build_object(
    'version', 1,
    'creada_en', privado.ahora(),
    'huella', privado.huella(tablas),
    'tablas', tablas
  );
end $$;

grant execute on function public.admin_copia() to authenticated;

-- Todo o nada, y solo en una base vacía. No se concede a nadie: la ejecuta el dueño desde el editor SQL de Supabase,
-- como explica el README. Las personas quedan sin cuenta.
create function privado.restaurar(p_copia jsonb) returns void
language plpgsql set search_path = ''
as $$
declare
  t jsonb := p_copia -> 'tablas';
begin
  if p_copia -> 'version' is distinct from '1' then
    raise exception using message = 'VERSION_NO_VALIDA';
  elsif t is null or p_copia ->> 'huella' is distinct from privado.huella(t) then
    raise exception using message = 'COPIA_DANADA';
  elsif exists (select from privado.persona) or exists (select from privado.actividad)
    or exists (select from privado.valor) or exists (select from privado.propuesta)
    or exists (select from privado.voto) or exists (select from privado.registro)
    or exists (select from privado.participacion)
  then
    raise exception using message = 'NO_VACIA';
  end if;

  -- Cada tabla, después de las que necesita.
  insert into privado.persona select * from jsonb_populate_recordset(null::privado.persona, t -> 'persona');
  insert into privado.actividad select * from jsonb_populate_recordset(null::privado.actividad, t -> 'actividad');
  insert into privado.valor select * from jsonb_populate_recordset(null::privado.valor, t -> 'valor');
  insert into privado.propuesta select * from jsonb_populate_recordset(null::privado.propuesta, t -> 'propuesta');
  insert into privado.voto select * from jsonb_populate_recordset(null::privado.voto, t -> 'voto');
  insert into privado.registro select * from jsonb_populate_recordset(null::privado.registro, t -> 'registro');
  insert into privado.participacion
    select * from jsonb_populate_recordset(null::privado.participacion, t -> 'participacion');

  -- La prueba de que no se ha perdido nada: copiar lo recién escrito da lo mismo. Si no, se deshace todo.
  if privado.contenido_de_la_copia() is distinct from t then
    raise exception using message = 'ESTRUCTURA_DISTINTA';
  end if;
end $$;
