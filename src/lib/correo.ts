// Supabase Auth identifica por correo: cada id se traduce a una dirección de un dominio que no existe.
// Sin dependencias, porque también lo usa scripts/servidor-local.ts desde Node.
export const DOMINIO_INTERNO = 'cuadripuntos.invalid'

export const correoInterno = (usuario: string): string => `${usuario.trim().toLowerCase()}@${DOMINIO_INTERNO}`
