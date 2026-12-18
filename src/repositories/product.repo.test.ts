import { assertEquals, assertExists } from '@std/assert'
import { sql } from '../db/client.ts'
import { runMigrations } from '../db/migrate.ts'
import {
  findProductById,
  findProductsByIds,
  insertProduct,
  listProducts,
} from './product.repo.ts'

const resetDb = async () => {
  await sql`TRUNCATE TABLE payments, order_items, orders, products CASCADE`
}

Deno.test({
  name: 'product.repo',
  fn: async (t) => {
    await runMigrations()
    await resetDb()

    let coffeeId = ''
    let cardId = ''

    await t.step('insertProduct inserts a product with stock', async () => {
      const product = await insertProduct({
        name: 'Coffee',
        priceCents: 350,
        stockQuantity: 10,
      })
      assertExists(product.id)
      assertEquals(product.name, 'Coffee')
      assertEquals(product.price_cents, 350)
      assertEquals(product.stock_quantity, 10)
      assertExists(product.created_at)
      coffeeId = product.id
    })

    await t.step(
      'insertProduct inserts a product with null stock (unlimited)',
      async () => {
        const product = await insertProduct({
          name: 'Digital Gift Card',
          priceCents: 2500,
          stockQuantity: null,
        })
        assertEquals(product.name, 'Digital Gift Card')
        assertEquals(product.price_cents, 2500)
        assertEquals(product.stock_quantity, null)
        cardId = product.id
      },
    )

    await t.step('listProducts returns all products', async () => {
      const products = await listProducts()
      assertEquals(products.length, 2)
      const names = products.map((p) => p.name)
      assertEquals(names.includes('Coffee'), true)
      assertEquals(names.includes('Digital Gift Card'), true)
    })

    await t.step('findProductById returns product or null', async () => {
      const found = await findProductById(coffeeId)
      assertExists(found)
      assertEquals(found.name, 'Coffee')

      const missing = await findProductById(
        '00000000-0000-0000-0000-000000000000',
      )
      assertEquals(missing, null)
    })

    await t.step('findProductsByIds returns matching products', async () => {
      const empty = await findProductsByIds([])
      assertEquals(empty, [])

      const found = await findProductsByIds([
        coffeeId,
        cardId,
        '00000000-0000-0000-0000-000000000000',
      ])
      assertEquals(found.length, 2)
    })

    await sql.end()
  },
})
