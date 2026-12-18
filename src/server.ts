import { server } from '@01edu/api/server'
import { log, routeHandler } from './routes.ts'

const fetch = server({ log, routeHandler })

export default {
  fetch(req: Request) {
    return fetch(req, new URL(req.url))
  },
}

log.info('server-start')
