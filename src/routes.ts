import { logger } from '@01edu/api/log'
import { makeRouter } from '@01edu/api/router'

export const log = await logger({})

export const routeHandler = makeRouter({}, { log })
