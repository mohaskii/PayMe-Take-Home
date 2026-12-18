import { respond } from '@01edu/api/response'
import type { CreateProductPayload } from '../dto/product.dto.ts'
import type { Product } from '../models/product.ts'
import { insertProduct, listProducts } from '../repositories/product.repo.ts'

export const createProduct = async (
  { name, priceCents, stockQuantity }: CreateProductPayload,
): Promise<Product> => {
  const trimmedName = name.trim()
  if (trimmedName.length === 0) {
    throw new respond.BadRequestError({
      message: 'Product name must not be empty',
    })
  }

  if (!Number.isInteger(priceCents) || priceCents <= 0) {
    throw new respond.BadRequestError({
      message: 'priceCents must be a positive integer',
    })
  }

  if (
    stockQuantity != null &&
    (!Number.isInteger(stockQuantity) || stockQuantity < 0)
  ) {
    throw new respond.BadRequestError({
      message: 'stockQuantity must be a non-negative integer',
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
