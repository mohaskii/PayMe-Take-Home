import { respond } from '@01edu/api/response'
import { withTransaction } from '../db/client.ts'
import type { CreateOrderPayload } from '../dto/order.dto.ts'
import type { OrderWithItems } from '../models/order.ts'
import type { Product } from '../models/product.ts'
import {
  findOrderById,
  insertOrder,
  insertOrderItems,
} from '../repositories/order.repo.ts'
import {
  decrementProductStock,
  lockProductsByIds,
} from '../repositories/product.repo.ts'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type PricedOrderItem = {
  productId: string
  quantity: number
  unitPriceCents: number
  tracksStock: boolean
}

const normalizeOrderItems = (
  items: CreateOrderPayload['items'],
): Map<string, number> => {
  if (items.length === 0) {
    throw new respond.BadRequestError({
      message: 'Order must contain at least one item',
    })
  }

  const quantityByProductId = new Map<string, number>()
  for (const { productId, quantity } of items) {
    if (!UUID_REGEX.test(productId)) {
      throw new respond.BadRequestError({
        message: `Invalid productId: ${productId}`,
      })
    }

    const isValidQuantity = Number.isInteger(quantity) && quantity > 0
    if (!isValidQuantity) {
      throw new respond.BadRequestError({
        message: 'Item quantity must be a positive integer',
      })
    }

    const currentQuantity = quantityByProductId.get(productId) ?? 0
    quantityByProductId.set(productId, currentQuantity + quantity)
  }

  return quantityByProductId
}

const buildPricedItems = (
  quantityByProductId: Map<string, number>,
  products: Product[],
): { totalCents: number; items: PricedOrderItem[] } => {
  const productById = new Map(products.map((product) => [product.id, product]))
  const items: PricedOrderItem[] = []
  let totalCents = 0

  for (const [productId, quantity] of quantityByProductId) {
    const product = productById.get(productId)
    if (product == null) {
      throw new respond.NotFoundError({
        message: `Product not found: ${productId}`,
      })
    }

    const hasEnoughStock = product.stock_quantity == null ||
      product.stock_quantity >= quantity
    if (!hasEnoughStock) {
      throw new respond.ConflictError({
        message: `Insufficient stock for product ${product.name}`,
      })
    }

    totalCents += product.price_cents * quantity
    items.push({
      productId,
      quantity,
      unitPriceCents: product.price_cents,
      tracksStock: product.stock_quantity != null,
    })
  }

  return { totalCents, items }
}

export const createOrder = async (
  { items }: CreateOrderPayload,
): Promise<OrderWithItems> => {
  const quantityByProductId = normalizeOrderItems(items)
  const productIds = [...quantityByProductId.keys()]

  return await withTransaction(async (tx) => {
    const products = await lockProductsByIds(productIds, tx)
    const priced = buildPricedItems(quantityByProductId, products)

    for (const item of priced.items) {
      if (!item.tracksStock) continue
      const updated = await decrementProductStock(
        { productId: item.productId, quantity: item.quantity },
        tx,
      )
      if (updated == null) {
        throw new respond.ConflictError({
          message: `Insufficient stock for product ${item.productId}`,
        })
      }
    }

    const order = await insertOrder({ totalCents: priced.totalCents }, tx)
    const createdItems = await insertOrderItems(
      { orderId: order.id, items: priced.items },
      tx,
    )

    return { ...order, items: createdItems }
  })
}

export const getOrder = async (orderId: string): Promise<OrderWithItems> => {
  if (!UUID_REGEX.test(orderId)) {
    throw new respond.BadRequestError({
      message: `Invalid orderId: ${orderId}`,
    })
  }

  const order = await findOrderById(orderId)
  if (order == null) {
    throw new respond.NotFoundError({
      message: `Order not found: ${orderId}`,
    })
  }

  return order
}
