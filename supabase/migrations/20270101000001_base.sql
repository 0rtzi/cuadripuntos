-- Personas y calendario de temporadas.
-- El navegador no toca tablas: solo llama a las funciones de public que se conceden al final.

-- Nada de lo que se cree nace con permisos. El de PUBLIC para ejecutar funciones es global: sin «in schema».
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from public, anon, authenticated, service_role;

create schema privado;

create table privado.persona (
  id uuid primary key default gen_random_uuid(),
  auth_id uuid unique references auth.users on delete set null,
  usuario text not null unique check (usuario ~ '^[a-z0-9_-]{2,20}$'),
  nombre text not null,
  inicial text not null,
  color text not null unique,
  activa boolean not null default true,
  admin boolean not null default false
);
alter table privado.persona enable row level security;

-- Reloj y fechas. Todas las reglas van en hora de Madrid.

-- Las pruebas sustituyen esta función para fijar el momento.
create function privado.ahora() returns timestamptz
language sql stable set search_path = ''
as $$ select now() $$;

create function privado.hoy() returns date
language sql stable set search_path = ''
as $$ select (privado.ahora() at time zone 'Europe/Madrid')::date $$;

-- El marcador de un año se destapa el 6 de enero siguiente a las 00:00.
create function privado.destape(anio int) returns timestamptz
language sql stable set search_path = ''
as $$ select make_timestamptz(anio + 1, 1, 6, 0, 0, 0, 'Europe/Madrid') $$;

create function privado.destapado(anio int) returns boolean
language sql stable set search_path = ''
as $$ select privado.ahora() >= privado.destape(anio) $$;

-- Quién llama.

create function privado.yo() returns uuid
language plpgsql stable set search_path = ''
as $$
declare
  persona_id uuid;
begin
  select id into persona_id from privado.persona where auth_id = auth.uid() and activa;
  if persona_id is null then
    raise exception using message = 'SIN_ACCESO';
  end if;
  return persona_id;
end $$;

create function privado.exigir_admin() returns void
language plpgsql stable set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  if not (select admin from privado.persona where id = yo) then
    raise exception using message = 'SOLO_ADMIN';
  end if;
end $$;

-- Funciones expuestas.

create function public.mi_perfil() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  return (
    select jsonb_build_object('id', id, 'usuario', usuario, 'nombre', nombre,
      'inicial', inicial, 'color', color, 'admin', admin)
    from privado.persona where id = yo
  );
end $$;

create function public.personas_activas() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform privado.yo();
  return (
    select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'inicial', inicial, 'color', color)
      order by nombre)
    from privado.persona where activa
  );
end $$;

create function public.estado_temporada() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  primera constant int := 2027;
  hoy date;
  anio int;
  margen int;
  proximo date;
begin
  perform privado.yo();
  hoy := privado.hoy();
  -- Antes de la primera temporada, la que está en curso es esa.
  anio := greatest(extract(year from hoy)::int, primera);
  -- Del 1 al 5 de enero el año anterior sigue tapado y admite cambios.
  if anio > primera and not privado.destapado(anio - 1) then
    margen := anio - 1;
  end if;
  proximo := (privado.destape(coalesce(margen, anio)) at time zone 'Europe/Madrid')::date;
  return jsonb_build_object(
    'hoy', hoy,
    'anio', anio,
    'proximo_destape', proximo,
    'dias', proximo - hoy,
    'margen_anio', margen,
    'destapados', array(
      select a from generate_series(primera, anio - 1) as a where privado.destapado(a) order by a
    )
  );
end $$;

grant execute on function
  public.mi_perfil(),
  public.personas_activas(),
  public.estado_temporada()
to authenticated;
