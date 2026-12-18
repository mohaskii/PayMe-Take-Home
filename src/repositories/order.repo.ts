import { type DbClient, sql } from '../db/client.ts'
import type {
  Order,
  OrderItem,
  OrderStatus,
  OrderWithItems,
} from '../models/order.ts'

type CreateOrderParams = {
  totalCents: number
}

type CreateOrderItemInput = {
  productId: string
  quantity: number
  unitPriceCents: number
}

type InsertOrderItemsParams = {
  orderId: string
  items: CreateOrderItemInput[]
}

type SetCheckoutLinkParams = {
  orderId: string
  checkoutToken: string
  checkoutExpiresAt: Date | null
}

type UpdateOrderStatusParams = {
  orderId: string
  status: OrderStatus
}

export const insertOrder = async (
  { totalCents }: CreateOrderParams,
  db: DbClient = sql,
): Promise<Order> => {
  const [order] = await db<Order[]>`
    INSERT INTO orders (total_cents)
    VALUES (${totalCents})
    RETURNING id, total_cents, status, checkout_token, checkout_expires_at, created_at, updated_at
  `
  return order
}

export const insertOrderItems = async (
  { orderId, items }: InsertOrderItemsParams,
  db: DbClient = sql,
): Promise<OrderItem[]> => {
  if (items.length === 0) return []
  const rows = items.map(({ productId, quantity, unitPriceCents }) => ({
    order_id: orderId,
    product_id: productId,
    quantity,
    unit_price_cents: unitPriceCents,
  }))
  return await db<OrderItem[]>`
    INSERT INTO order_items ${
    db(rows, 'order_id', 'product_id', 'quantity', 'unit_price_cents')
  }
    RETURNING id, order_id, product_id, quantity, unit_price_cents
  `
}

export const findOrderItemsByOrderId = async (
  orderId: string,
  db: DbClient = sql,
): Promise<OrderItem[]> => {
  return await db<OrderItem[]>`
    SELECT id, order_id, product_id, quantity, unit_price_cents
    FROM order_items
    WHERE order_id = ${orderId}
  `
}

export const findOrderById = async (
  id: string,
  db: DbClient = sql,
): Promise<OrderWithItems | null> => {
  const [order] = await db<Order[]>`
    SELECT id, total_cents, status, checkout_token, checkout_expires_at, created_at, updated_at
    FROM orders
    WHERE id = ${id}
  `
  if (!order) return null
  const items = await findOrderItemsByOrderId(order.id, db)
  return { ...order, items }
}

export const findOrderByCheckoutToken = async (
  token: string,
  db: DbClient = sql,
): Promise<OrderWithItems | null> => {
  const [order] = await db<Order[]>`
    SELECT id, total_cents, status, checkout_token, checkout_expires_at, created_at, updated_at
    FROM orders
    WHERE checkout_token = ${token}
  `
  if (!order) return null
  const items = await findOrderItemsByOrderId(order.id, db)
  return { ...order, items }
}

export const lockOrderById = async (
  id: string,
  db: DbClient,
): Promise<Order | null> => {
  const [order] = await db<Order[]>`
    SELECT id, total_cents, status, checkout_token, checkout_expires_at, created_at, updated_at
    FROM orders
    WHERE id = ${id}
    FOR UPDATE
  `
  return order ?? null
}

export const lockOrderByCheckoutToken = async (
  token: string,
  db: DbClient,
): Promise<Order | null> => {
  const [order] = await db<Order[]>`
    SELECT id, total_cents, status, checkout_token, checkout_expires_at, created_at, updated_at
    FROM orders
    WHERE checkout_token = ${token}
    FOR UPDATE
  `
  return order ?? null
}

export const setOrderCheckoutLink = async (
  { orderId, checkoutToken, checkoutExpiresAt }: SetCheckoutLinkParams,
  db: DbClient = sql,
): Promise<Order | null> => {
  const [order] = await db<Order[]>`
    UPDATE orders
    SET checkout_token = ${checkoutToken},
        checkout_expires_at = ${checkoutExpiresAt},
        updated_at = NOW()
    WHERE id = ${orderId}
      AND status <> 'paid'
    RETURNING id, total_cents, status, checkout_token, checkout_expires_at, created_at, updated_at
  `
  return order ?? null
}

export const updateOrderStatus = async (
  { orderId, status }: UpdateOrderStatusParams,
  db: DbClient = sql,
): Promise<Order | null> => {
  const [order] = await db<Order[]>`
    UPDATE orders
    SET status = ${status},
        updated_at = NOW()
    WHERE id = ${orderId}
      AND status <> 'paid'
    RETURNING id, total_cents, status, checkout_token, checkout_expires_at, created_at, updated_at
  `
  return order ?? null
}
