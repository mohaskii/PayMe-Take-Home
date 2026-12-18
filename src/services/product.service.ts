import { respond } from '@01edu/api/response'
import type { CreateProductPayload } from '../dto/product.dto.ts'
import type { Product } from '../models/product.ts'
import { insertProduct, listProducts } from '../repositories/product.repo.ts'
import { isNonNegativeInt32, isPositiveInt32 } from '../utils/validation.ts'

export const createProduct = async (
  { name, priceCents, stockQuantity }: CreateProductPayload,
): Promise<Product> => {
  const trimmedName = name.trim()
  if (trimmedName.length === 0) {
    throw new respond.BadRequestError({
      message: 'Product name must not be empty',
    })
  }

  const isValidPrice = isPositiveInt32(priceCents)
  if (!isValidPrice) {
    throw new respond.BadRequestError({
      message: 'priceCents must be a positive 32-bit integer',
    })
  }

  const isValidStock = stockQuantity == null ||
    isNonNegativeInt32(stockQuantity)
  if (!isValidStock) {
    throw new respond.BadRequestError({
      message: 'stockQuantity must be a non-negative 32-bit integer',
    })
  }

  return await insertProduct({
    name: trimmedName,
    priceCents,
    stockQuantity: stockQuantity ?? null,
  })
}

export const getProducts = async (): Promise<Product[]> => {
  return await listProducts()
}
