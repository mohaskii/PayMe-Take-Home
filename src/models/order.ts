export type OrderStatus = 'pending' | 'paid' | 'failed'

export type Order = {
  id: string
  total_cents: number
  status: OrderStatus
  checkout_token: string | null
  checkout_expires_at: Date | null
  created_at: Date
  updated_at: Date
}

export type OrderItem = {
  id: string
  order_id: string
  product_id: string
  quantity: number
  unit_price_cents: number
}

export type OrderWithItems = Order & {
  items: OrderItem[]
}
