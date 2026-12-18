import { logger } from '@01edu/api/log'
import { makeRouter } from '@01edu/api/router'
import { orderRoutes } from './handlers/order.routes.ts'
import { productRoutes } from './handlers/product.routes.ts'

export const log = await logger({})

export const routeHandler = makeRouter(
  {
    ...productRoutes,
    ...orderRoutes,
  },
  { log },
)
