import { type DbClient, sql } from '../db/client.ts'
import type { Product } from '../models/product.ts'

export interface CreateProductParams {
  name: string
  priceCents: number
  stockQuantity: number | null
}

export const insertProduct = async (
  params: CreateProductParams,
  db: DbClient = sql,
): Promise<Product> => {
  const [product] = await db<Product[]>`
    INSERT INTO products (name, price_cents, stock_quantity)
    VALUES (${params.name}, ${params.priceCents}, ${params.stockQuantity})
    RETURNING id, name, price_cents, stock_quantity, created_at
  `
  return product
}

export const listProducts = async (db: DbClient = sql): Promise<Product[]> => {
  return await db<Product[]>`
    SELECT id, name, price_cents, stock_quantity, created_at
    FROM products
    ORDER BY created_at DESC
  `
}

export const findProductById = async (
  id: string,
  db: DbClient = sql,
): Promise<Product | null> => {
  const [product] = await db<Product[]>`
    SELECT id, name, price_cents, stock_quantity, created_at
    FROM products
    WHERE id = ${id}
  `
  return product ?? null
}

export const findProductsByIds = async (
  ids: string[],
  db: DbClient = sql,
): Promise<Product[]> => {
  if (ids.length === 0) return []
  return await db<Product[]>`
    SELECT id, name, price_cents, stock_quantity, created_at
    FROM products
    WHERE id = ANY(${ids}::uuid[])
  `
}
