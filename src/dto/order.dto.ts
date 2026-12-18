import {
  ARR,
  type Asserted,
  LIST,
  NUM,
  OBJ,
  optional,
  STR,
} from '@01edu/api/validator'
import type { OrderItem, OrderWithItems } from '../models/order.ts'

export const OrderStatusSchema = LIST(['pending', 'paid', 'failed'] as const)

export const OrderItemInput = OBJ({
  productId: STR('Product UUID'),
  quantity: NUM('Quantity to order (integer > 0)'),
})

export const CreateOrderInput = OBJ({
  items: ARR(OrderItemInput, 'Non-empty list of products and quantities'),
})

export type CreateOrderPayload = Asserted<typeof CreateOrderInput>

export const GetOrderInput = OBJ({
  orderId: STR('Order UUID'),
})

export const OrderItemResponse = OBJ({
  id: STR('Order item UUID'),
  productId: STR('Product UUID'),
  quantity: NUM('Ordered quantity'),
  unitPriceCents: NUM('Unit price snapshot in cents'),
})

export const OrderResponse = OBJ({
  id: STR('Order UUID'),
  totalCents: NUM('Computed order total in cents'),
  status: OrderStatusSchema,
  checkoutToken: optional(STR('Checkout link token if generated')),
  checkoutExpiresAt: optional(STR('ISO 8601 checkout expiry timestamp')),
  items: ARR(OrderItemResponse, 'Order line items'),
  createdAt: STR('ISO 8601 creation timestamp'),
  updatedAt: STR('ISO 8601 last update timestamp'),
})

export type OrderDto = Asserted<typeof OrderResponse>

export const toOrderItemDto = (item: OrderItem) => {
  return {
    id: item.id,
    productId: item.product_id,
    quantity: item.quantity,
    unitPriceCents: item.unit_price_cents,
  }
}

export const toOrderDto = (order: OrderWithItems): OrderDto => {
  return {
    id: order.id,
    totalCents: order.total_cents,
    status: order.status,
    checkoutToken: order.checkout_token ?? undefined,
    checkoutExpiresAt: order.checkout_expires_at?.toISOString(),
    items: order.items.map(toOrderItemDto),
    createdAt: order.created_at.toISOString(),
    updatedAt: order.updated_at.toISOString(),
  }
}
