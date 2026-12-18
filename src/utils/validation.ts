export const MAX_INT32 = 2_147_483_647

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isValidUuid = (value: string): boolean => {
  return UUID_REGEX.test(value)
}

export const isPositiveInt32 = (value: number): boolean => {
  return Number.isInteger(value) && value > 0 && value <= MAX_INT32
}

export const isNonNegativeInt32 = (value: number): boolean => {
  return Number.isInteger(value) && value >= 0 && value <= MAX_INT32
}
