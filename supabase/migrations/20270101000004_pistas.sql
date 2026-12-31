-- Pistas: lo que cada persona puede saber de sí misma antes del destape.
--
-- Solo valores aproximados. Ni los puntos ni el número de registros salen de aquí: hasta el quinto se dice cuántos faltan
-- y desde entonces, nada. Lo que se añada a lo que devuelve esta función tiene que cumplir lo mismo.

create function public.mis_pistas(p_anio int) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  necesarios constant int := 5;
  yo uuid := privado.yo();
  cuantos int;
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  if p_anio is null or p_anio not between 2027 and privado.temporada_de(privado.ahora()) then
    raise exception using message = 'DATOS_NO_VALIDOS';
  end if;
  select count(*) into cuantos from privado.puntuan where persona_id = yo and anio = p_anio;
  if cuantos < necesarios then
    return jsonb_build_object('faltan', necesarios - cuantos);
  end if;
  return (
    with mias as (
      select x.registro_id, x.fecha, x.puntos, a.categoria
      from privado.puntuan x join privado.actividad a on a.id = x.actividad_id
      where x.persona_id = yo and x.anio = p_anio
    ),
    -- Diez cuadros por el método del resto mayor: a cada categoría, sus décimos enteros, y los que sobran, de uno en uno
    -- a las que más cerca se han quedado del siguiente.
    por_categoria as (
      select c.categoria, c.orden, 10 * sum(m.puntos) / t.total as enteros, 10 * sum(m.puntos) % t.total as resto
      from unnest(array['deporte', 'comida', 'planes', 'viajes', 'retos']) with ordinality as c(categoria, orden)
      join mias m on m.categoria = c.categoria
      cross join (select sum(puntos) as total from mias) t
      group by c.categoria, c.orden, t.total
    ),
    repartidas as (
      select categoria, orden, enteros + case
        when row_number() over (order by resto desc, orden) <= 10 - sum(enteros) over () then 1 else 0
      end as decimos
      from por_categoria
    ),
    por_mes as (
      select mes, coalesce(sum(m.puntos), 0) as puntos
      from generate_series(1, 12) as mes left join mias m on extract(month from m.fecha) = mes
      group by mes
    ),
    mejor as (
      select mes, puntos from por_mes order by puntos desc, mes desc limit 1
    ),
    companero as (
      select q.id, q.nombre
      from mias m
      join privado.participacion p on p.registro_id = m.registro_id and p.persona_id <> yo and p.estado = 'confirmada'
      join privado.persona q on q.id = p.persona_id
      group by q.id
      order by count(*) desc, max(m.fecha) desc, q.nombre, q.id limit 1
    )
    select jsonb_build_object(
      'faltan', 0,
      'categorias', (
        select jsonb_agg(jsonb_build_object('categoria', categoria, 'decimos', decimos) order by orden)
        from repartidas where decimos > 0
      ),
      -- Cuatro tamaños respecto al mejor mes; cero, solo si no hay nada.
      'meses', (select jsonb_agg(ceil(4.0 * m.puntos / mejor.puntos)::int order by m.mes) from por_mes m, mejor),
      'mejor_mes', (select mes from mejor),
      'companero', (select jsonb_build_object('id', id, 'nombre', nombre) from companero)
    )
  );
end $$;

grant execute on function public.mis_pistas(int) to authenticated;
