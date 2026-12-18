import {
  ARR,
  type Asserted,
  NUM,
  OBJ,
  optional,
  STR,
} from '@01edu/api/validator'
import type { Product } from '../models/product.ts'

export const CreateProductInput = OBJ({
  name: STR('Product display name'),
  priceCents: NUM('Price in integer cents (> 0)'),
  stockQuantity: optional(NUM('Optional stock quantity (>= 0)')),
})

export type CreateProductPayload = Asserted<typeof CreateProductInput>

export const ProductResponse = OBJ({
  id: STR('Product UUID'),
  name: STR('Product display name'),
  priceCents: NUM('Price in integer cents'),
  stockQuantity: optional(NUM('Available stock, omitted if unlimited')),
  createdAt: STR('ISO 8601 creation timestamp'),
})

export type ProductDto = Asserted<typeof ProductResponse>

export const ListProductsResponse = OBJ({
  products: ARR(ProductResponse, 'List of products'),
})

export type ListProductsDto = Asserted<typeof ListProductsResponse>

export const toProductDto = (product: Product): ProductDto => {
  return {
    id: product.id,
    name: product.name,
    priceCents: product.price_cents,
    stockQuantity: product.stock_quantity ?? undefined,
    createdAt: product.created_at.toISOString(),
  }
}
