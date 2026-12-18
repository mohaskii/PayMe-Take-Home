import { respond } from '@01edu/api/response'
import { route } from '@01edu/api/router'
import {
  CreateOrderInput,
  GetOrderInput,
  OrderResponse,
  toOrderDto,
} from '../dto/order.dto.ts'
import { createOrder, getOrder } from '../services/order.service.ts'

export const orderRoutes = {
  'POST/api/orders': route({
    input: CreateOrderInput,
    output: OrderResponse,
    fn: async (_ctx, payload) => {
      const order = await createOrder(payload)
      return respond.Created(toOrderDto(order))
    },
  }),

  'GET/api/orders': route({
    input: GetOrderInput,
    output: OrderResponse,
    fn: async (_ctx, { orderId }) => {
      const order = await getOrder(orderId)
      return toOrderDto(order)
    },
  }),
}
