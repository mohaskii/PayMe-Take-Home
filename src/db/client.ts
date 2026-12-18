import postgres from 'postgres'

const databaseUrl = Deno.env.get('DATABASE_URL') ||
  'postgres://postgres:postgres@localhost:5432/payme'

export const sql = postgres(databaseUrl)
