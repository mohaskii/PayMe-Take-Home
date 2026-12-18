export type PaymentStatus = 'pending' | 'paid' | 'failed'

export type Payment = {
  id: string
  order_id: string
  amount_cents: number
  status: PaymentStatus
  idempotency_key: string | null
  failure_reason: string | null
  created_at: Date
  updated_at: Date
}
