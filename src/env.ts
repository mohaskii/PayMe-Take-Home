import { ENV } from '@01edu/api/env'

export const DATABASE_URL = ENV(
  'DATABASE_URL',
  'postgres://postgres:postgres@localhost:5434/payme',
)

const DEFAULT_SIMULATION_DELAY_MS = 1500
const parsedDelay = Number(
  ENV('PAYMENT_SIMULATION_DELAY_MS', String(DEFAULT_SIMULATION_DELAY_MS)),
)
const isValidDelay = Number.isInteger(parsedDelay) && parsedDelay >= 0

export const PAYMENT_SIMULATION_DELAY_MS = isValidDelay
  ? parsedDelay
  : DEFAULT_SIMULATION_DELAY_MS
