import postgres from 'postgres'
import { DATABASE_URL } from '../env.ts'

export const sql = postgres(DATABASE_URL)

export type DbClient = typeof sql

export const withTransaction = <T>(
  fn: (tx: DbClient) => Promise<T>,
): Promise<T> => {
  return sql.begin((tx) => fn(tx as unknown as DbClient)) as Promise<T>
}
