import { assertEquals, assertExists } from '@std/assert'
import { sql } from '../db/client.ts'
import { runMigrations } from '../db/migrate.ts'
import { insertProduct } from './product.repo.ts'
import {
  findOrderByCheckoutToken,
  findOrderById,
  insertOrder,
  insertOrderItems,
  setOrderCheckoutLink,
  updateOrderStatus,
} from './order.repo.ts'

const resetDb = async () => {
  await sql`TRUNCATE TABLE payments, order_items, orders, products CASCADE`
}

Deno.test({
  name: 'order.repo',
  fn: async (t) => {
    await runMigrations()
    await resetDb()

    const coffee = await insertProduct({
      name: 'Coffee',
      priceCents: 350,
      stockQuantity: 10,
    })
    const cookie = await insertProduct({
      name: 'Cookie',
      priceCents: 200,
      stockQuantity: 5,
    })

    let orderId = ''

    await t.step(
      'insertOrder and insertOrderItems create an order with items',
      async () => {
        const order = await insertOrder({ totalCents: 900 })
        assertExists(order.id)
        assertEquals(order.total_cents, 900)
        assertEquals(order.status, 'pending')
        assertEquals(order.checkout_token, null)
        orderId = order.id

        const items = await insertOrderItems({
          orderId,
          items: [
            { productId: coffee.id, quantity: 2, unitPriceCents: 350 },
            { productId: cookie.id, quantity: 1, unitPriceCents: 200 },
          ],
        })
        assertEquals(items.length, 2)
      },
    )

    await t.step('findOrderById returns the order with its items', async () => {
      const found = await findOrderById(orderId)
      assertExists(found)
      assertEquals(found.id, orderId)
      assertEquals(found.total_cents, 900)
      assertEquals(found.items.length, 2)

      const missing = await findOrderById(
        '00000000-0000-0000-0000-000000000000',
      )
      assertEquals(missing, null)
    })

    await t.step(
      'setOrderCheckoutLink and findOrderByCheckoutToken link and lookup order',
      async () => {
        const expiresAt = new Date(Date.now() + 900_000)
        const updated = await setOrderCheckoutLink({
          orderId,
          checkoutToken: 'tok_test_123',
          checkoutExpiresAt: expiresAt,
        })
        assertExists(updated)
        assertEquals(updated.checkout_token, 'tok_test_123')

        const found = await findOrderByCheckoutToken('tok_test_123')
        assertExists(found)
        assertEquals(found.id, orderId)
        assertEquals(found.items.length, 2)

        const missing = await findOrderByCheckoutToken('tok_missing')
        assertEquals(missing, null)
      },
    )

    await t.step(
      'updateOrderStatus updates status and protects paid orders',
      async () => {
        const updated = await updateOrderStatus({ orderId, status: 'paid' })
        assertExists(updated)
        assertEquals(updated.status, 'paid')

        const downgraded = await updateOrderStatus({
          orderId,
          status: 'failed',
        })
        assertEquals(downgraded, null)

        const newLinkOnPaid = await setOrderCheckoutLink({
          orderId,
          checkoutToken: 'tok_after_paid',
          checkoutExpiresAt: new Date(Date.now() + 900_000),
        })
        assertEquals(newLinkOnPaid, null)
      },
    )

    await sql.end()
  },
})
