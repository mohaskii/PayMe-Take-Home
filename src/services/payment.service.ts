import { respond } from '@01edu/api/response'
import { type DbClient, withTransaction } from '../db/client.ts'
import type {
  CreateCheckoutLinkPayload,
  PayCheckoutPayload,
} from '../dto/checkout.dto.ts'
import { PAYMENT_SIMULATION_DELAY_MS } from '../env.ts'
import type { Order, OrderWithItems } from '../models/order.ts'
import type { Payment } from '../models/payment.ts'
import {
  findOrderByCheckoutToken,
  lockOrderByCheckoutToken,
  lockOrderById,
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
import { isPositiveInt32, isValidUuid } from '../utils/validation.ts'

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

const isOrderCheckoutExpired = (
  order: Pick<Order, 'checkout_expires_at'>,
): boolean => {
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
  if (!isValidUuid(orderId)) {
    throw new respond.BadRequestError({
      message: `Invalid orderId: ${orderId}`,
    })
  }

  const ttlSeconds = expiresInSeconds ?? DEFAULT_CHECKOUT_TTL_SECONDS
  const isValidTtl = isPositiveInt32(ttlSeconds)
  if (!isValidTtl) {
    throw new respond.BadRequestError({
      message: 'expiresInSeconds must be a positive 32-bit integer',
    })
  }

  const checkoutToken = `chk_${crypto.randomUUID().replaceAll('-', '')}`
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000)

  const updatedOrder = await withTransaction(async (tx) => {
    const order = await lockOrderById(orderId, tx)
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

    const latestPayment = await findLatestPaymentByOrderId(order.id, tx)
    const hasPendingPayment = latestPayment?.status === 'pending'
    if (hasPendingPayment) {
      throw new respond.ConflictError({
        message: 'A payment for this order is currently pending',
      })
    }

    return await setOrderCheckoutLink(
      {
        orderId: order.id,
        checkoutToken,
        checkoutExpiresAt: expiresAt,
      },
      tx,
    )
  })

  if (updatedOrder == null) {
    throw new respond.ConflictError({
      message: 'Order has already been paid',
    })
  }

  return {
    orderId: updatedOrder.id,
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
  db?: DbClient,
): Promise<Payment | null> => {
  const existing = await findPaymentByIdempotencyKey(idempotencyKey, db)
  if (existing == null) return null

  const belongsToSameOrder = existing.order_id === orderId
  if (!belongsToSameOrder) {
    throw new respond.ConflictError({
      message: 'Idempotency key was already used for a different order',
    })
  }

  return existing
}

type PaymentCreationResult = {
  payment: Payment
  orderId: string
  isNewlyCreated: boolean
}

const createOrReusePayment = async (
  trimmedToken: string,
  normalizedKey: string | null,
): Promise<PaymentCreationResult> => {
  try {
    return await withTransaction(async (tx) => {
      const order = await lockOrderByCheckoutToken(trimmedToken, tx)
      if (order == null) {
        throw new respond.NotFoundError({
          message: 'Checkout link not found',
        })
      }

      if (normalizedKey != null) {
        const existing = await resolveIdempotentPayment(
          normalizedKey,
          order.id,
          tx,
        )
        if (existing != null) {
          return { payment: existing, orderId: order.id, isNewlyCreated: false }
        }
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

      const payment = await insertPayment(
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

      return { payment, orderId: order.id, isNewlyCreated: true }
    })
  } catch (error) {
    if (isPostgresUniqueViolation(error)) {
      if (normalizedKey != null) {
        const order = await findOrderByCheckoutToken(trimmedToken)
        if (order != null) {
          const existing = await resolveIdempotentPayment(
            normalizedKey,
            order.id,
          )
          if (existing != null) {
            return {
              payment: existing,
              orderId: order.id,
              isNewlyCreated: false,
            }
          }
        }
      }
      throw new respond.ConflictError({
        message: 'A payment for this order is already pending or completed',
      })
    }
    throw error
  }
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

  const normalizedKey = idempotencyKey?.trim() || null
  const { payment, orderId, isNewlyCreated } = await createOrReusePayment(
    trimmedToken,
    normalizedKey,
  )

  if (isNewlyCreated) {
    schedulePaymentProcessing({
      paymentId: payment.id,
      orderId,
      simulateOutcome: simulateOutcome ?? undefined,
    })
  }

  return payment
}

export const getPayment = async (paymentId: string): Promise<Payment> => {
  if (!isValidUuid(paymentId)) {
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
