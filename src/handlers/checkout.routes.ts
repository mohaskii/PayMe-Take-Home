import { respond } from '@01edu/api/response'
import { route } from '@01edu/api/router'
import {
  CheckoutDetailsResponse,
  CheckoutLinkResponse,
  CreateCheckoutLinkInput,
  GetCheckoutInput,
  GetPaymentInput,
  PayCheckoutInput,
  PaymentResponse,
  toPaymentDto,
} from '../dto/checkout.dto.ts'
import { toOrderDto } from '../dto/order.dto.ts'
import {
  generateCheckoutLink,
  getCheckoutDetails,
  getPayment,
  initiatePayment,
} from '../services/payment.service.ts'

export const checkoutRoutes = {
  'POST/api/checkout': route({
    input: CreateCheckoutLinkInput,
    output: CheckoutLinkResponse,
    fn: async (ctx, payload) => {
      const link = await generateCheckoutLink(payload, ctx.url.origin)
      return respond.Created(link)
    },
  }),

  'GET/api/checkout': route({
    input: GetCheckoutInput,
    output: CheckoutDetailsResponse,
    fn: async (_ctx, { token }) => {
      const { order, expired, latestPayment } = await getCheckoutDetails(token)
      return {
        order: toOrderDto(order),
        expired,
        latestPayment: latestPayment != null
          ? toPaymentDto(latestPayment)
          : undefined,
      }
    },
  }),

  'POST/api/checkout/pay': route({
    input: PayCheckoutInput,
    output: PaymentResponse,
    fn: async (_ctx, payload) => {
      const payment = await initiatePayment(payload)
      const dto = toPaymentDto(payment)
      return payment.status === 'pending' ? respond.Accepted(dto) : dto
    },
  }),

  'GET/api/payments': route({
    input: GetPaymentInput,
    output: PaymentResponse,
    fn: async (_ctx, { paymentId }) => {
      const payment = await getPayment(paymentId)
      return toPaymentDto(payment)
    },
  }),
}
