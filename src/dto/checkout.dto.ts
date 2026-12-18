import {
  type Asserted,
  BOOL,
  LIST,
  NUM,
  OBJ,
  optional,
  STR,
} from '@01edu/api/validator'
import type { Payment } from '../models/payment.ts'
import { OrderResponse } from './order.dto.ts'

export const PaymentStatusSchema = LIST(['pending', 'paid', 'failed'] as const)

export const CreateCheckoutLinkInput = OBJ({
  orderId: STR('Order UUID to generate a checkout link for'),
  expiresInSeconds: optional(
    NUM('Optional checkout link TTL in seconds (default 900)'),
  ),
})

export type CreateCheckoutLinkPayload = Asserted<typeof CreateCheckoutLinkInput>

export const CheckoutLinkResponse = OBJ({
  orderId: STR('Order UUID'),
  checkoutToken: STR('Opaque token identifying the checkout session'),
  checkoutUrl: STR('Checkout URL (QR code target)'),
  expiresAt: STR('ISO 8601 expiry timestamp'),
})

export type CheckoutLinkDto = Asserted<typeof CheckoutLinkResponse>

export const GetCheckoutInput = OBJ({
  token: STR('Checkout token from the checkout link'),
})

export const PayCheckoutInput = OBJ({
  token: STR('Checkout token from the checkout link'),
  idempotencyKey: optional(
    STR('Optional idempotency key to safely retry payment requests'),
  ),
  simulateOutcome: optional(
    LIST(
      ['paid', 'failed'] as const,
      'Optional deterministic outcome for testing (defaults to random)',
    ),
  ),
})

export type PayCheckoutPayload = Asserted<typeof PayCheckoutInput>

export const GetPaymentInput = OBJ({
  paymentId: STR('Payment UUID'),
})

export const PaymentResponse = OBJ({
  id: STR('Payment UUID'),
  orderId: STR('Order UUID'),
  amountCents: NUM('Payment amount in cents'),
  status: PaymentStatusSchema,
  idempotencyKey: optional(STR('Idempotency key if supplied')),
  failureReason: optional(STR('Reason for failure when status is failed')),
  createdAt: STR('ISO 8601 creation timestamp'),
  updatedAt: STR('ISO 8601 last update timestamp'),
})

export type PaymentDto = Asserted<typeof PaymentResponse>

export const CheckoutDetailsResponse = OBJ({
  order: OrderResponse,
  expired: BOOL('Whether the checkout link is expired'),
  latestPayment: optional(PaymentResponse),
})

export type CheckoutDetailsDto = Asserted<typeof CheckoutDetailsResponse>

export const toPaymentDto = (payment: Payment): PaymentDto => {
  return {
    id: payment.id,
    orderId: payment.order_id,
    amountCents: payment.amount_cents,
    status: payment.status,
    idempotencyKey: payment.idempotency_key ?? undefined,
    failureReason: payment.failure_reason ?? undefined,
    createdAt: payment.created_at.toISOString(),
    updatedAt: payment.updated_at.toISOString(),
  }
}
