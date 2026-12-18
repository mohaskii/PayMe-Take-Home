import { respond } from '@01edu/api/response'
import { withTransaction } from '../db/client.ts'
import type {
  CreateCheckoutLinkPayload,
  PayCheckoutPayload,
} from '../dto/checkout.dto.ts'
import { PAYMENT_SIMULATION_DELAY_MS } from '../env.ts'
import type { OrderWithItems } from '../models/order.ts'
import type { Payment } from '../models/payment.ts'
import {
  findOrderByCheckoutToken,
  findOrderById,
  setOrderCheckoutLink,
  updateOrderStatus,
} from '../repositories/order.repo.ts'
import {
  finalizePendingPayment,
  findLatestPaymentByOrderId,
  findPaymentById,
  findPaymentByIdempotencyKey,
  insertPayment,
} from '../repositories/payment.repo.ts'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const DEFAULT_CHECKOUT_TTL_SECONDS = 900
const SIMULATED_SUCCESS_RATE = 0.8

type CheckoutLinkResult = {
  orderId: string
  checkoutToken: string
  checkoutUrl: string
  expiresAt: string
}

type CheckoutDetails = {
  order: OrderWithItems
  expired: boolean
  latestPayment: Payment | null
}

type ProcessPaymentParams = {
  paymentId: string
  orderId: string
  simulateOutcome?: 'paid' | 'failed'
}

const isPostgresUniqueViolation = (error: unknown): boolean => {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505'
  )
}

const isOrderCheckoutExpired = (order: OrderWithItems): boolean => {
  return (
    order.checkout_expires_at != null &&
    order.checkout_expires_at.getTime() < Date.now()
  )
}

const processSimulatedPayment = async (
  { paymentId, orderId, simulateOutcome }: ProcessPaymentParams,
): Promise<void> => {
  const outcome: 'paid' | 'failed' = simulateOutcome ??
    (Math.random() < SIMULATED_SUCCESS_RATE ? 'paid' : 'failed')
  const failureReason = outcome === 'failed'
    ? 'Simulated payment processor decline'
    : null

  await withTransaction(async (tx) => {
    const finalized = await finalizePendingPayment(
      { paymentId, status: outcome, failureReason },
      tx,
    )
    if (finalized == null) return
    await updateOrderStatus({ orderId, status: outcome }, tx)
  })
}

const schedulePaymentProcessing = (params: ProcessPaymentParams): void => {
  setTimeout(() => {
    processSimulatedPayment(params).catch((error) => {
      console.error('Failed to process simulated payment:', error)
    })
  }, PAYMENT_SIMULATION_DELAY_MS)
}

export const generateCheckoutLink = async (
  { orderId, expiresInSeconds }: CreateCheckoutLinkPayload,
  baseUrl: string,
): Promise<CheckoutLinkResult> => {
  if (!UUID_REGEX.test(orderId)) {
    throw new respond.BadRequestError({
      message: `Invalid orderId: ${orderId}`,
    })
  }

  const ttlSeconds = expiresInSeconds ?? DEFAULT_CHECKOUT_TTL_SECONDS
  const isValidTtl = Number.isInteger(ttlSeconds) && ttlSeconds > 0
  if (!isValidTtl) {
    throw new respond.BadRequestError({
      message: 'expiresInSeconds must be a positive integer',
    })
  }

  const order = await findOrderById(orderId)
  if (order == null) {
    throw new respond.NotFoundError({
      message: `Order not found: ${orderId}`,
    })
  }

  const isAlreadyPaid = order.status === 'paid'
  if (isAlreadyPaid) {
    throw new respond.ConflictError({
      message: 'Order has already been paid',
    })
  }

  const latestPayment = await findLatestPaymentByOrderId(order.id)
  const hasPendingPayment = latestPayment?.status === 'pending'
  if (hasPendingPayment) {
    throw new respond.ConflictError({
      message: 'A payment for this order is currently pending',
    })
  }

  const checkoutToken = `chk_${crypto.randomUUID().replaceAll('-', '')}`
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000)

  await setOrderCheckoutLink({
    orderId: order.id,
    checkoutToken,
    checkoutExpiresAt: expiresAt,
  })

  return {
    orderId: order.id,
    checkoutToken,
    checkoutUrl: `${baseUrl}/api/checkout?token=${checkoutToken}`,
    expiresAt: expiresAt.toISOString(),
  }
}

export const getCheckoutDetails = async (
  token: string,
): Promise<CheckoutDetails> => {
  const trimmedToken = token.trim()
  if (trimmedToken.length === 0) {
    throw new respond.BadRequestError({
      message: 'Checkout token is required',
    })
  }

  const order = await findOrderByCheckoutToken(trimmedToken)
  if (order == null) {
    throw new respond.NotFoundError({
      message: 'Checkout link not found',
    })
  }

  const latestPayment = await findLatestPaymentByOrderId(order.id)
  const expired = isOrderCheckoutExpired(order)

  return { order, expired, latestPayment }
}

const resolveIdempotentPayment = async (
  idempotencyKey: string,
  orderId: string,
): Promise<Payment | null> => {
  const existing = await findPaymentByIdempotencyKey(idempotencyKey)
  if (existing == null) return null

  const belongsToSameOrder = existing.order_id === orderId
  if (!belongsToSameOrder) {
    throw new respond.ConflictError({
      message: 'Idempotency key was already used for a different order',
    })
  }

  return existing
}

export const initiatePayment = async (
  { token, idempotencyKey, simulateOutcome }: PayCheckoutPayload,
): Promise<Payment> => {
  const trimmedToken = token.trim()
  if (trimmedToken.length === 0) {
    throw new respond.BadRequestError({
      message: 'Checkout token is required',
    })
  }

  const order = await findOrderByCheckoutToken(trimmedToken)
  if (order == null) {
    throw new respond.NotFoundError({
      message: 'Checkout link not found',
    })
  }

  const normalizedKey = idempotencyKey?.trim() || null
  if (normalizedKey != null) {
    const existing = await resolveIdempotentPayment(normalizedKey, order.id)
    if (existing != null) return existing
  }

  const isAlreadyPaid = order.status === 'paid'
  if (isAlreadyPaid) {
    throw new respond.ConflictError({
      message: 'Order has already been paid',
    })
  }

  const isExpired = isOrderCheckoutExpired(order)
  if (isExpired) {
    throw new respond.GoneError({
      message: 'Checkout link has expired',
    })
  }

  let payment: Payment
  try {
    payment = await withTransaction(async (tx) => {
      const created = await insertPayment(
        {
          orderId: order.id,
          amountCents: order.total_cents,
          idempotencyKey: normalizedKey,
        },
        tx,
      )
      if (order.status === 'failed') {
        await updateOrderStatus({ orderId: order.id, status: 'pending' }, tx)
      }
      return created
    })
  } catch (error) {
    if (isPostgresUniqueViolation(error)) {
      if (normalizedKey != null) {
        const existing = await resolveIdempotentPayment(normalizedKey, order.id)
        if (existing != null) return existing
      }
      throw new respond.ConflictError({
        message: 'A payment for this order is already pending or completed',
      })
    }
    throw error
  }

  schedulePaymentProcessing({
    paymentId: payment.id,
    orderId: order.id,
    simulateOutcome: simulateOutcome ?? undefined,
  })

  return payment
}

export const getPayment = async (paymentId: string): Promise<Payment> => {
  if (!UUID_REGEX.test(paymentId)) {
    throw new respond.BadRequestError({
      message: `Invalid paymentId: ${paymentId}`,
    })
  }

  const payment = await findPaymentById(paymentId)
  if (payment == null) {
    throw new respond.NotFoundError({
      message: `Payment not found: ${paymentId}`,
    })
  }

  return payment
}
