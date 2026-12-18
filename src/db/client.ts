import postgres from 'postgres'

const databaseUrl = Deno.env.get('DATABASE_URL') ||
  'postgres://postgres:postgres@localhost:5432/payme'

export const sql = postgres(databaseUrl)

export type DbClient = typeof sql

export const withTransaction = <T>(
  fn: (tx: DbClient) => Promise<T>,
): Promise<T> => {
  return sql.begin((tx) => fn(tx as unknown as DbClient)) as Promise<T>
}
