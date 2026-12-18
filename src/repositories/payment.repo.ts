import { type DbClient, sql } from '../db/client.ts'
import type { Payment } from '../models/payment.ts'

type CreatePaymentParams = {
  orderId: string
  amountCents: number
  idempotencyKey?: string | null
}

type FinalizePaymentParams = {
  paymentId: string
  status: 'paid' | 'failed'
  failureReason?: string | null
}

export const insertPayment = async (
  { orderId, amountCents, idempotencyKey = null }: CreatePaymentParams,
  db: DbClient = sql,
): Promise<Payment> => {
  const [payment] = await db<Payment[]>`
    INSERT INTO payments (order_id, amount_cents, idempotency_key)
    VALUES (${orderId}, ${amountCents}, ${idempotencyKey})
    RETURNING id, order_id, amount_cents, status, idempotency_key, failure_reason, created_at, updated_at
  `
  return payment
}

export const findPaymentById = async (
  id: string,
  db: DbClient = sql,
): Promise<Payment | null> => {
  const [payment] = await db<Payment[]>`
    SELECT id, order_id, amount_cents, status, idempotency_key, failure_reason, created_at, updated_at
    FROM payments
    WHERE id = ${id}
  `
  return payment ?? null
}

export const findLatestPaymentByOrderId = async (
  orderId: string,
  db: DbClient = sql,
): Promise<Payment | null> => {
  const [payment] = await db<Payment[]>`
    SELECT id, order_id, amount_cents, status, idempotency_key, failure_reason, created_at, updated_at
    FROM payments
    WHERE order_id = ${orderId}
    ORDER BY created_at DESC
    LIMIT 1
  `
  return payment ?? null
}

export const findPaymentByIdempotencyKey = async (
  idempotencyKey: string,
  db: DbClient = sql,
): Promise<Payment | null> => {
  const [payment] = await db<Payment[]>`
    SELECT id, order_id, amount_cents, status, idempotency_key, failure_reason, created_at, updated_at
    FROM payments
    WHERE idempotency_key = ${idempotencyKey}
  `
  return payment ?? null
}

/**
 * Transitions a payment from 'pending' to a terminal state ('paid' | 'failed').
 * Returns null if the payment does not exist or is no longer pending.
 */
export const finalizePendingPayment = async (
  { paymentId, status, failureReason = null }: FinalizePaymentParams,
  db: DbClient = sql,
): Promise<Payment | null> => {
  const [payment] = await db<Payment[]>`
    UPDATE payments
    SET status = ${status},
        failure_reason = ${failureReason},
        updated_at = NOW()
    WHERE id = ${paymentId}
      AND status = 'pending'
    RETURNING id, order_id, amount_cents, status, idempotency_key, failure_reason, created_at, updated_at
  `
  return payment ?? null
}
