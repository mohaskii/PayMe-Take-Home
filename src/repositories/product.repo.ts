import { type DbClient, sql } from '../db/client.ts'
import type { Product } from '../models/product.ts'

type CreateProductParams = {
  name: string
  priceCents: number
  stockQuantity: number | null
}

type DecrementStockParams = {
  productId: string
  quantity: number
}

export const insertProduct = async (
  { name, priceCents, stockQuantity }: CreateProductParams,
  db: DbClient = sql,
): Promise<Product> => {
  const [product] = await db<Product[]>`
    INSERT INTO products (name, price_cents, stock_quantity)
    VALUES (${name}, ${priceCents}, ${stockQuantity})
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

/**
 * Locks product rows (FOR UPDATE) to prevent stock race conditions (overselling),
 * ordered deterministically by UUID (ORDER BY id) to prevent deadlocks when
 * concurrent orders reference overlapping products.
 */
export const lockProductsByIds = async (
  ids: string[],
  db: DbClient,
): Promise<Product[]> => {
  if (ids.length === 0) return []
  return await db<Product[]>`
    SELECT id, name, price_cents, stock_quantity, created_at
    FROM products
    WHERE id = ANY(${ids}::uuid[])
    ORDER BY id
    FOR UPDATE
  `
}

/**
 * Atomically decrements stock only when sufficient tracked stock remains.
 * Returns null if stock is insufficient or unlimited (NULL).
 */
export const decrementProductStock = async (
  { productId, quantity }: DecrementStockParams,
  db: DbClient,
): Promise<Product | null> => {
  const [updated] = await db<Product[]>`
    UPDATE products
    SET stock_quantity = stock_quantity - ${quantity}
    WHERE id = ${productId}
      AND stock_quantity IS NOT NULL
      AND stock_quantity >= ${quantity}
    RETURNING id, name, price_cents, stock_quantity, created_at
  `
  return updated ?? null
}
