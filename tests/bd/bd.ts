// Arnés de pruebas: un Postgres en memoria (PGlite) con una imitación de Supabase y las migraciones reales.
import { PGlite, type Transaction } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'

// Concede permisos de más a propósito: las pruebas fallan si las migraciones no los retiran.
const SUPABASE_DE_MENTIRA = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`

const MIGRACIONES = new URL('../../supabase/migrations/', import.meta.url)

// Datos inventados: usuario, nombre, inicial y color.
const PERSONAS = [
  ['ana', 'Ana', 'A', '#ff5a38'],
  ['benat', 'Beñat', 'B', '#2b48e0'],
  ['carla', 'Carla', 'C', '#ffc72e'],
  ['dani', 'Dani', 'D', '#1fae7c'],
  ['eva', 'Eva', 'E', '#ffb0cf'],
  ['iker', 'Iker', 'I', '#9fd4ff'],
  ['jon', 'Jon', 'J', '#d9d5e6'],
  ['maite', 'Maite', 'M', '#c9e265'],
]

interface Llamadas {
  rpc<T>(funcion: string, args?: Record<string, unknown>): Promise<T>
  sql<T>(texto: string): Promise<T[]>
}

export interface Bd {
  sql<T>(texto: string, params?: unknown[]): Promise<T[]>
  /** Como el editor SQL de Supabase: una o varias órdenes seguidas, todo o nada. Devuelve las filas de la última. */
  editor<T>(texto: string): Promise<T[]>
  fijarAhora(iso: string): Promise<void>
  como(usuario: string | null): Llamadas
  /** Como como(), pero con el identificador de la cuenta: para las que se crean después. */
  cuenta(authId: string | null): Llamadas
  /** Como la Edge Function: rol service_role y sin persona. */
  servicio(): Llamadas
  id(usuario: string): string
}

/** Con `personas: []`, como un proyecto recién creado. */
export async function crearBd({ personas: iniciales = PERSONAS } = {}): Promise<Bd> {
  const pg = new PGlite()
  await pg.exec(SUPABASE_DE_MENTIRA)
  for (const archivo of readdirSync(MIGRACIONES).filter((a) => a.endsWith('.sql')).sort()) {
    await pg.exec(readFileSync(new URL(archivo, MIGRACIONES), 'utf8'))
  }

  const personas = new Map<string, { id: string; authId: string }>()
  for (const [usuario, nombre, inicial, color] of iniciales) {
    const authId = crypto.randomUUID()
    await pg.query('insert into auth.users(id) values ($1)', [authId])
    const { rows } = await pg.query<{ id: string }>(
      `insert into privado.persona(auth_id, usuario, nombre, inicial, color, admin)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [authId, usuario, nombre, inicial, color, usuario === 'ana'],
    )
    personas.set(usuario, { id: rows[0].id, authId })
  }

  function persona(usuario: string) {
    const encontrada = personas.get(usuario)
    if (!encontrada) throw new Error(`No existe la persona de prueba «${usuario}»`)
    return encontrada
  }

  // Como llega una petición a Supabase: con su rol y, si hay sesión, su identificador.
  function llamadas(rol: 'anon' | 'authenticated' | 'service_role', sub: string): Llamadas {
    function conSesion<T>(hacer: (tx: Transaction) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub])
        await tx.exec(`set local role ${rol}`)
        return hacer(tx)
      })
    }
    return {
      rpc<T>(funcion: string, args: Record<string, unknown> = {}) {
        const nombres = Object.keys(args)
        const lista = nombres.map((nombre, i) => `${nombre} => $${i + 1}`).join(', ')
        return conSesion(async (tx) => {
          const { rows } = await tx.query<{ resultado: T }>(
            `select public.${funcion}(${lista}) as resultado`,
            Object.values(args),
          )
          return rows[0].resultado
        })
      },
      sql<T>(texto: string) {
        return conSesion(async (tx) => (await tx.query<T>(texto)).rows)
      },
    }
  }

  const cuenta = (authId: string | null) =>
    authId === null ? llamadas('anon', '') : llamadas('authenticated', authId)

  return {
    async sql<T>(texto: string, params?: unknown[]) {
      return (await pg.query<T>(texto, params)).rows
    },
    async editor<T>(texto: string) {
      return ((await pg.exec(texto)).at(-1)?.rows ?? []) as T[]
    },
    async fijarAhora(iso) {
      const instante = new Date(iso).toISOString()
      await pg.exec(`create or replace function privado.ahora() returns timestamptz
        language sql stable set search_path = '' as $$ select '${instante}'::timestamptz $$`)
    },
    como: (usuario) => cuenta(usuario === null ? null : persona(usuario).authId),
    cuenta,
    servicio: () => llamadas('service_role', ''),
    id: (usuario) => persona(usuario).id,
  }
}
