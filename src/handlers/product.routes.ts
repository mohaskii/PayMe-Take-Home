import { respond } from '@01edu/api/response'
import { route } from '@01edu/api/router'
import {
  CreateProductInput,
  ListProductsResponse,
  ProductResponse,
  toProductDto,
} from '../dto/product.dto.ts'
import { createProduct, getProducts } from '../services/product.service.ts'

export const productRoutes = {
  'POST/api/products': route({
    input: CreateProductInput,
    output: ProductResponse,
    fn: async (_ctx, payload) => {
      const product = await createProduct(payload)
      return respond.Created(toProductDto(product))
    },
  }),

  'GET/api/products': route({
    output: ListProductsResponse,
    fn: async () => {
      const products = await getProducts()
      return { products: products.map(toProductDto) }
    },
  }),
}
